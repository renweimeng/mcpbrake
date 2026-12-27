# mcpbrake

还没调用工具，MCP 的工具说明已经占了多少上下文？mcpbrake 能数出每个工具的 token，取消勾选就能看到总量变化。选好后，把生成的命令前缀放到客户端里，就能限制它能调用哪些工具。

[English](README.md) · [策略说明](docs/METHODOLOGY.md) · [MIT](LICENSE)

## 先试试官方 Filesystem 服务

装好 Node.js 22+ 和 npm，在仓库根目录运行

```sh
npm ci --ignore-scripts
node bin/mcpbrake.js audit --probe --read-only --html tools.html -- ./node_modules/.bin/mcp-server-filesystem ./docs
```

打开 **tools.html**，从 **Full** 切到 **Read-only**。在 Filesystem 2.6.0 上，工具从 **18 个减到 10 个**。再取消勾选一个，看看还能省多少 token。

![Filesystem 和 Memory 合计从 5,365 降到 2,795 个 token，右侧正在编辑 Filesystem 策略](docs/preview-dashboard.png)

这条命令只给 Filesystem 开放 `./docs` 目录，启动后读取工具清单。上图还加入了 Memory 和代理实测日志。想看同样的双服务报告，运行 `node scripts/real.mjs --preview && node scripts/preview.mjs`，打开 `docs/preview.html`。

| 官方服务 | 保留工具 | 全部 → 只读的 token 数 | 降幅 |
|---|---:|---:|---:|
| Filesystem 2.6.0 | 10 / 18 | 3,540 → 2,021 | 42.9% |
| Memory 2.2.4 | 3 / 9 | 1,825 → 774 | 57.6% |
| Everything 2.5.1 | 13 / 23 | 3,014 → 1,265 | 58.0% |

表里用 `o200k_base` 对整份工具清单计数。若客户端按需加载，实际占用可能更少。

## 看看自己的配置

```sh
node bin/mcpbrake.js audit --html
```

打开 **mcpbrake.html**，检查目录范围过宽、远程地址、未锁定版本的包和疑似明文密钥。这一步只读配置，不启动服务。看到 **Unmetered** 表示还缺工具清单。可以在 `--probe --` 后填入信任的启动命令，或用 `--manifest tools.json` 导入已保存的清单。

## 让勾选结果生效

在 **Policy builder** 选好服务，点 **Copy prefix**，把复制的内容放在原有 stdio 命令前面。比如，只开放只读工具并记录拦截事件时，客户端的启动命令可以写成

```sh
node bin/mcpbrake.js wrap --read-only --audit-log events.jsonl -- ./node_modules/.bin/mcp-server-filesystem ./docs
```

这个例子从仓库根目录启动。如果客户端工作目录不同，请换成绝对路径。启动后，代理会等待标准输入里的 MCP 消息。

- 代理会过滤 `tools/list` 并拒绝对隐藏工具的直接调用，也会检查 `.env`、`~/.ssh` 等敏感路径，遮盖能识别的密钥并截短过长的文本。
- 只运行可信服务。代理能检查经过标准输入输出的消息，服务进程自身仍可访问文件和网络。
- 运行 `node bin/mcpbrake.js audit --audit-log events.jsonl --html events.html` 复查日志。点 **Share card** 可导出不含工具名和事件时间的 PNG 或 SVG。

![双服务的工具数量、token 降幅和拦截统计](docs/preview-share-card.png)

用 `npm test`、`npm run integration` 和 `npm run interop` 分别运行单元测试、真实服务测试和 SDK 互通测试。
