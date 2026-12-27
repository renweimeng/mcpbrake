# Policy, evidence and limits

## What runs

- `audit` reads recognized JSON, JSONC and TOML locations for Claude Code, Claude Desktop, Codex, Cursor and VS Code, plus common Gemini CLI, Antigravity and Copilot paths. Repeat `--config FILE` to replace discovery. Unavailable, malformed, linked or oversized inputs are counted. Configuration scanning never expands variables, installs packages or launches a server. A found entry need not be enabled or reachable.
- `audit --manifest FILE` reads a complete tools array, an object with `tools`, or a JSON-RPC result with `result.tools`. Repeat for several catalogs. `audit --probe -- COMMAND` launches exactly the reviewed command with no shell and requests protocol discovery and tool listings only. When either is present add `--config` explicitly to include config evidence. Server startup itself executes code.
- `wrap -- COMMAND` launches one trusted local stdio server. Child environment defaults to essential user, path, locale and temporary directory variables. Repeat `--pass-env NAME` only if needed. No arbitrary environment is copied. Only MCP messages are written to stdout. Server stderr is drained privately.
- Private HTML is created exclusively with mode 0600. It may expose recognizable tool labels and event times. Only the separate `--redact` projection or share download omits those details. Check whether aggregate counts are safe to share. Event log entries record actions on messages. A single request may have multiple entries.

## Filtering and approvals

```json
{
  "readOnly": true,
  "only": ["list_directory", "read_text_file"],
  "drop": ["read_media_file"],
  "maxOutputBytes": 16384
}
```

Pass this file with `--policy policy.json`. The CLI and file allowlists intersect. Denylists combine. An empty `only` array hides every tool. `--read-only` requires a previously listed tool with an explicit positive read-only hint, no destructive hint and no recognized conflicting name. A change notification invalidates metadata. Read-only clients must list tools again. Allowed names still pass through the path, credential and mutation checks. Server hints and names can be misleading.

The default rejects known mutations. `--approve-writes` offers one decision per high-risk request on a Unix controlling terminal. Only `allow once` approves, with 15 seconds to respond. No terminal, timeout, a second pending decision or an explicit refusal defaults to denial. A cancellation aborts pending approval. An approval cannot override a hard name, read-only, path or credential block. A prompt displays the sanitized tool label only. Approve only when you know what the calling client is doing. Avoid granting a broad server root.

Text goes through credential-pattern replacement before the serialized result budget applies. The budget defaults to 16 KiB and includes JSON quoting, metadata and repeated fields. A narrow unconstrained string mirror can be changed consistently. Other large or sensitive structured responses and large binary content are refused. Truncation loses information. The rules cannot recognize all encodings, delayed side effects, application-specific semantics or changes between path validation and access. Risk reports identify language clues or a capability combination. Neither proves an attack.

## Wire behavior

The [modern stdio binding](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio) and [version negotiation](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) use newline-separated UTF-8 JSON-RPC. A probe first tries `server/discover` with per-request metadata. Legacy responses or silence permit a fallback to [initialization](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle). Known modern errors stay modern. Only 2026-07-28 is implemented for modern negotiation. Set `--protocol legacy` or `--protocol modern` on an explicit probe for diagnostics. The wrapper forwards the client's protocol and performs no handshake of its own. No HTTP or SSE proxy is provided.

[Tools](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) keep their pagination cursor even when a filtered page is empty. Hidden calls return application code −41001. Normal upstream errors retain their semantics unless unsafe. The proxy limits frames to 8 MiB and active client requests to 512. The probe limits listings to 64 pages, 2,048 definitions and 8 MiB. `--timeout` is per request, 6 seconds for a probe and 120 seconds for wrapping by default. A probe also has a total deadline. A wrapper timeout sends a cancellation upstream. A server may ignore it.

## Token measurement

The pinned `gpt-tokenizer` computes o200k_base tokens for a compact array of name, optional description and inputSchema, preserving server order. A fully hidden catalog is counted as zero exposed definition tokens. Per-row sizes omit array punctuation. The browser stores precomputed inner and final contributions so that local tool selection can be recomputed without embedding descriptions or input schemas. The attached log is historical and does not change with a checkbox. SDK normalization and deferred loading can change both client-visible tool counts and token totals.

The proxy is a message filter. Apply independent operating-system access controls and network isolation for untrusted processes. No automatic telemetry, account creation, key handling service or network inspection is included.
