# mcpbrake

How much context do your MCP tools take up before the first call? Measure a server’s tool definitions, uncheck the ones you don’t use, then put the resulting policy between your client and the server.

[简体中文](README.zh-CN.md) · [Policy reference](docs/METHODOLOGY.md) · [MIT](LICENSE)

## Try it on the official Filesystem server

From the repo root with Node.js 22+ and npm, run

```sh
npm ci --ignore-scripts
node bin/mcpbrake.js audit --probe --read-only --html tools.html -- ./node_modules/.bin/mcp-server-filesystem ./docs
```

Open **tools.html**. Switch from **Full** to **Read-only**. On Filesystem 2.6.0 that takes the catalog from **18 tools to 10**. Uncheck another tool and watch the token count change.

![Filesystem and Memory together drop from 5,365 to 2,795 definition tokens. The policy on the right covers Filesystem.](docs/preview-dashboard.png)

The command starts Filesystem with access to `./docs` and asks for its catalog. The screenshot adds Memory and a log of real wrapper checks. Recreate that two-server report with `node scripts/real.mjs --preview && node scripts/preview.mjs`, then open `docs/preview.html`.

| Official server | Tools kept | Full → read-only tokens | Reduction |
|---|---:|---:|---:|
| Filesystem 2.6.0 | 10 of 18 | 3,540 → 2,021 | 42.9% |
| Memory 2.2.4 | 3 of 9 | 1,825 → 774 | 57.6% |
| Everything 2.5.1 | 13 of 23 | 3,014 → 1,265 | 58.0% |

These counts use `o200k_base` on a serialized tool list. Clients that load tools on demand may use less context.

## Check your own setup

```sh
node bin/mcpbrake.js audit --html
```

Open **mcpbrake.html** to review broad paths, remote endpoints, unpinned packages and possible secrets. This reads configuration files without starting any server. **Unmetered** means the tool list is still missing. Use `--probe --` with a command you trust, or `--manifest tools.json` with a saved catalog.

## Apply a policy

Choose a server in **Policy builder**. **Copy prefix** gives you the part to put before its existing stdio command. For example, to expose read-only tools and log guard actions, configure your client to launch

```sh
node bin/mcpbrake.js wrap --read-only --audit-log events.jsonl -- ./node_modules/.bin/mcp-server-filesystem ./docs
```

The example assumes the client starts in this repo. Use absolute paths if it starts elsewhere. The wrapper waits for MCP messages on stdin.

- `wrap` filters `tools/list` and rejects direct calls to hidden tools. It checks sensitive paths such as `.env` and `~/.ssh`, masks recognized secrets and limits long text responses.
- Only run trusted servers. The wrapper sees stdio messages. A server process still has its own filesystem and network access.
- Review the log with `node bin/mcpbrake.js audit --audit-log events.jsonl --html events.html`. Use **Share card** for a PNG or SVG without tool names or event times.

![Summary of the two catalogs and intervention counts](docs/preview-share-card.png)

Run `npm test`, `npm run integration` and `npm run interop` for the unit, server and SDK tests.
