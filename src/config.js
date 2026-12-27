import { parse as parseToml } from 'smol-toml'
import * as jsonc from 'jsonc-parser'
import fs from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, basename } from 'node:path'
import { readLocal, obj } from './common.js'

export function candidates(home = homedir(), cwd = process.cwd(), env = process.env) {
  const app =
    process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support')
      : process.platform === 'win32'
        ? env.APPDATA || join(home, 'AppData', 'Roaming')
        : env.XDG_CONFIG_HOME || join(home, '.config')
  const roots = [
    ['Claude Code', join(home, '.claude.json')],
    ['Claude Code', join(cwd, '.mcp.json')],
    ['Claude Desktop', join(app, 'Claude', 'claude_desktop_config.json')],
    ['Codex', join(env.CODEX_HOME || join(home, '.codex'), 'config.toml')],
    ['Codex', join(home, '.codex', 'config.toml')],
    ['Codex project', join(cwd, '.codex', 'config.toml')],
    ['Cursor', join(home, '.cursor', 'mcp.json')],
    ['Cursor project', join(cwd, '.cursor', 'mcp.json')],
    ['VS Code', join(app, 'Code', 'User', 'mcp.json')],
    ['VS Code project', join(cwd, '.vscode', 'mcp.json')],
    ['Copilot', join(home, '.copilot', 'mcp-config.json')],
    ['Gemini CLI', join(home, '.gemini', 'settings.json')],
    ['Antigravity', join(home, '.gemini', 'antigravity', 'mcp_config.json')],
  ]
  if (env.CLAUDE_CONFIG_DIR) roots.push(['Claude Code', join(env.CLAUDE_CONFIG_DIR, '.claude.json')])
  try {
    for (const de of fs.readdirSync(home, { withFileTypes: true })) {
      if (de.isDirectory() && /^\.codex-[\w-]+$/.test(de.name))
        roots.push(['Codex profile', join(home, de.name, 'config.toml')])
    }
  } catch {}
  return roots
}

function installed(cmd, args) {
  const exe = basename(cmd.replaceAll('\\', '/'))
    .toLowerCase()
    .replace(/\.(?:exe|cmd)$/, '')
  if (!['npx', 'npm', 'pnpm', 'bunx', 'uvx', 'uv', 'yarn'].includes(exe)) return false
  let start = 0
  if (['npm', 'yarn', 'pnpm', 'uv'].includes(exe)) {
    const i = args.findIndex((x) => ['exec', 'dlx', 'tool'].includes(x))
    if (i < 0) return false
    start = i + 1
    if (exe === 'uv' && args[start] === 'run') start++
  }
  const value = args.slice(start).find((s) => !s.startsWith('-'))
  return !value || !/(?:@|==)\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i.test(value)
}
const wide = (s) =>
  /^(?:[a-z]:[\\/]*|[\\/]|(?:[~]|[\\/](?:users|home|data|root|etc|var|tmp|mnt|opt)|\$\{?home\}?)[\\/]*|[\\/](?:users|home)[\\/][^\\/]+[\\/]*|[.][.][\\/]*)$/i.test(
    s.trim(),
  )
const placeholder = (s) =>
  /^(?:Bearer\s+)?(?:\$\{[^}]+\}|\$[\w]+|%[^%]+%|\{\{[^}]+\}\})$/i.test(s.trim())
const keyword =
  /(?:^|[_-])(?:api[_-]?key|token|password|passwd|secret|authorization|access[_-]?key|auth|cookie)(?:$|[_-])/i
function credentialField(o) {
  return (
    obj(o) &&
    Object.entries(o).some(
      ([k, v]) => keyword.test(k) && typeof v === 'string' && v.trim() && !placeholder(v),
    )
  )
}
export function inspectEntry(item, number, scope) {
  const fields = [],
    flags = []
  if (!obj(item)) return { number, scope, kind: 'invalid', flags: ['invalid-entry'], fields }
  const cmd = typeof item.command === 'string' ? item.command : ''
  const args = Array.isArray(item.args) ? item.args.filter((x) => typeof x === 'string') : []
  const endpoint = [item.url, item.serverUrl, item.httpUrl].find(
    (x) => typeof x === 'string' && x.length,
  )
  const kind = endpoint ? 'remote' : cmd ? 'stdio' : 'invalid'
  if (kind === 'remote') flags.push('remote-endpoint')
  if (
    kind === 'invalid' ||
    (item.args !== undefined && (!Array.isArray(item.args) || item.args.length !== args.length)) ||
    (endpoint && cmd)
  )
    flags.push('invalid-entry')
  if (item.disabled === true || item.enabled === false) flags.push('disabled')
  if (installed(cmd, args)) flags.push('unpinned-installer')
  if ([item.cwd, ...args].some((x) => typeof x === 'string' && wide(x.replace(/^--[\w-]+=/, ''))))
    flags.push('broad-path')
  for (const k of ['env', 'headers', 'http_headers']) if (credentialField(item[k])) fields.push(k)
  for (const k of ['bearerToken', 'apiKey', 'token', 'password'])
    if (typeof item[k] === 'string' && item[k] && !placeholder(item[k])) fields.push(k)
  if (
    args.some((a, i) => {
      const m = /^--?(?:api[-_]?key|token|password|secret|authorization)(?:=(.*))?$/i.exec(a)
      const v = m && (m[1] ?? args[i + 1])
      return (
        (v && !placeholder(v) && !v.startsWith('-')) ||
        /^(?:Bearer |sk-|ghp_|github_pat_)\S{12,}/i.test(a)
      )
    })
  )
    fields.push('args')
  if (
    endpoint &&
    (/:\/\/[^\/\s]+:[^\/\s]+@/.test(endpoint) ||
      /[?&](?:api_key|token|key|secret)=[^&$]/i.test(endpoint))
  )
    fields.push('url')
  if (fields.length) flags.push('literal-credential')
  return { number, scope, kind, flags, fields }
}
export function readConfig(text, toml = false) {
  const errors = []
  const root = toml
    ? parseToml(text)
    : jsonc.parse(text, errors, { allowTrailingComma: true, disallowComments: false })
  if (!obj(root) || errors.length) throw Error()
  const out = []
  const visit = (group, scope) => {
    if (!obj(group)) throw Error()
    for (const item of Object.values(group)) {
      if (out.length >= 4096) throw Error()
      out.push(inspectEntry(item, out.length + 1, scope))
    }
  }
  for (const k of ['mcp_servers', 'mcpServers', 'servers']) if (Object.hasOwn(root, k)) visit(root[k], k)
  if (obj(root.projects))
    for (const p of Object.values(root.projects))
      if (obj(p) && Object.hasOwn(p, 'mcpServers')) visit(p.mcpServers, 'project')
  return out
}

export function scanConfigs(configs = [], roots = candidates()) {
  const paths = configs.length ? configs.map((p) => ['Explicit', p]) : roots
  const seen = new Set(),
    files = []
  const counts = {
    locations: 0,
    found: 0,
    parsed: 0,
    unreadable: 0,
    withServers: 0,
    entries: 0,
    stdio: 0,
    remote: 0,
    invalid: 0,
    flags: {},
  }
  for (const [client, p] of paths) {
    const name = resolve(p)
    if (seen.has(name)) continue
    seen.add(name)
    counts.locations++
    try {
      fs.lstatSync(name)
    } catch (e) {
      if (e.code === 'ENOENT' && !configs.length) continue
      counts.unreadable++
      files.push({ client, status: 'unavailable' })
      continue
    }
    counts.found++
    try {
      const entries = readConfig(readLocal(name, 16 * 1024 ** 2), name.toLowerCase().endsWith('.toml'))
      counts.parsed++
      counts.entries += entries.length
      if (entries.length) counts.withServers++
      for (const e of entries) {
        counts[e.kind]++
        for (const f of e.flags) counts.flags[f] = (counts.flags[f] || 0) + 1
      }
      files.push({ client, status: 'parsed', entries })
    } catch {
      counts.unreadable++
      files.push({ client, status: 'skipped' })
    }
  }
  return { counts, files }
}
