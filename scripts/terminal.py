"""A controlling PTY carries approval traffic. stdin/stdout stay on independent pipes."""
import fcntl
import json
import os
import pathlib
import pty
import select
import shutil
import subprocess
import tempfile
import termios
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
CLI = ROOT / "bin" / "mcpbrake.js"
FILES = ROOT / "node_modules" / ".bin" / "mcp-server-filesystem"


def run_case(root, name, answer):
    target = root / ("guarded-" + name + ".txt")
    master, slave = pty.openpty()

    def leader():
        os.setsid()
        fcntl.ioctl(slave, termios.TIOCSCTTY, 0)

    p = subprocess.Popen(
        [NODE, CLI, "wrap", "--approve-writes", "--", FILES, root],
        cwd=root, env={"PATH": os.environ["PATH"], "HOME": str(root)},
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        pass_fds=(slave,), preexec_fn=leader, bufsize=0,
    )
    os.close(slave)

    def send(method, number=None, **args):
        msg = {"jsonrpc": "2.0", "method": method, "params": args}
        if number is not None:
            msg["id"] = number
        p.stdin.write(json.dumps(msg).encode() + b"\n")

    def reply(number, timeout=5):
        while True:
            if not select.select([p.stdout], [], [], timeout)[0]:
                raise AssertionError("protocol response timed out")
            raw = p.stdout.readline()
            assert raw and b"allow once" not in raw and b"/dev/tty" not in raw
            msg = json.loads(raw)
            assert msg["jsonrpc"] == "2.0"
            if "id" in msg:
                assert msg["id"] == number
                return msg

    try:
        send("initialize", 1, protocolVersion="2025-11-25", capabilities={},
             clientInfo={"name": "terminal-test", "version": "1"})
        assert reply(1)["result"]["protocolVersion"] == "2025-11-25"
        send("notifications/initialized")
        send("tools/list", 2)
        assert any(t["name"] == "write_file" for t in reply(2)["result"]["tools"])
        send("tools/call", 3, name="write_file",
             arguments={"path": str(target), "content": "one explicit approval"})
        assert select.select([master], [], [], 5)[0], "no terminal prompt"
        prompt = os.read(master, 4096)
        assert b"allow once" in prompt and b"write_file" in prompt
        assert str(root).encode() not in prompt and b"one explicit approval" not in prompt
        assert not target.exists()
        start = time.monotonic()
        if name == "cancel":
            send("ping", 91)
            assert "result" in reply(91)
            send("notifications/cancelled", requestId=3)
            send("ping", 92)
            assert "result" in reply(92)
            assert not target.exists()
            p.stdin.close()
            p.wait(timeout=4)
            assert p.returncode == 0 and not target.exists()
            print("cancel PASS, concurrent ping and cancellation during approval, no write",flush=True)
            return
        if answer is not None:
            os.write(master, answer)
        result = reply(3, 20)
        elapsed = time.monotonic() - start
        if name == "once":
            assert "result" in result and not result["result"].get("isError")
            assert target.read_text() == "one explicit approval"
        else:
            assert result["error"]["code"] == -41001
            assert not target.exists()
        if name == "timeout":
            assert 14.5 <= elapsed < 19
        send("ping", 4)
        assert "result" in reply(4)
        p.stdin.close()
        p.wait(timeout=5)
        assert p.returncode == 0 and p.stderr.read() == b""
        print(name, "PASS", round(elapsed, 3), "s, follow-up ping OK, stderr empty", flush=True)
    finally:
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(timeout=3)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
        os.close(master)
        for f in [p.stdin, p.stdout, p.stderr]:
            f.close()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="brake-pty-") as d:
        for case, text in [("once", b"allow once\n"), ("deny", b"deny\n"), ("cancel", None), ("timeout", None)]:
            run_case(pathlib.Path(d), case, text)
