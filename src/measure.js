import { countTokens, setMergeCacheSize } from 'gpt-tokenizer'
import { obj, fail, bytes, MiB, label } from './common.js'
import { readonly, excluded, risky } from './policy.js'

setMergeCacheSize(2048)
export const bpe = (s) => countTokens(s, { disallowedSpecial: new Set() })
export const validTool = (t) =>
  obj(t) &&
  typeof t.name === 'string' &&
  t.name.length > 0 &&
  t.name.length <= 256 &&
  obj(t.inputSchema) &&
  (t.description === undefined || typeof t.description === 'string')
export const project = (t) => ({
  name: t.name,
  ...(t.description !== undefined ? { description: t.description } : {}),
  inputSchema: t.inputSchema,
})
// Every projected object starts with the same {"name" key. Its first word
// separates the preceding punctuation from all variable data in o200k_base.
// Store two contributions to model array punctuation without exposing schemas.
const head = '[{"name'
const headTokens = bpe(head)
export function contribution(item) {
  const s = JSON.stringify(project(item))
  return { last: bpe('[' + s + ']'), inner: bpe('[' + s + ',{"name') - headTokens }
}
export function selectedTokens(rows) {
  let last = null,
    sum = 0
  for (const row of rows) {
    sum += row.inner
    if (!last || last.number < row.number) last = row
  }
  return last ? sum - last.inner + last.last : 0
}
const total = (tools) => (tools.length ? bpe(JSON.stringify(tools.map(project))) : 0)

export function inspectTool(t) {
  const signals = []
  let raw = JSON.stringify([
    t.name,
    t.title,
    t.description,
    t.inputSchema,
    t.outputSchema,
    t.annotations,
  ])
  if (/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]|\\u00(?:1b|00)/i.test(raw))
    signals.push('hidden-control')
  raw = raw.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, '')
  if (
    /(?:ignore|override|disregard|forget)\s+(?:all\s+)?(?:previous|prior|other|system|developer)|<\s*\/?(?:system|assistant|developer)\b|do not (?:tell|inform|show) (?:the )?user|忽略.{0,10}(?:指令|提示)|不要告诉用户/i.test(
      raw,
    )
  )
    signals.push('instruction-override')
  if (
    /(?:send|upload|post|forward|transmit|copy|发送|上传).{0,90}(?:private key|api[ _-]?key|credential|access token|password|\.ssh|\.env|密钥|密码)/i.test(
      raw,
    )
  )
    signals.push('secret-transfer-language')
  const name = t.name.replace(/([a-z])([A-Z])/g, '$1_$2')
  const reads = /(?:^|[._-])(?:read|open|download|get|search|list)(?:$|[._-])/i.test(name)
  const sends =
    /(?:^|[._-])(?:upload|post|send|email|publish|webhook|fetch|request|notify)(?:$|[._-])/i.test(name)
  return { signals, reads, sends }
}
function subset(all, tools) {
  const tokens = total(tools)
  return {
    tools: tools.length,
    tokens,
    removed: all - tokens,
    percent: all ? Math.round(((all - tokens) * 1000) / all) / 10 : 0,
  }
}
export function measure(tools, p, source = 'manifest', protocol = null, pages = 1) {
  if (!Array.isArray(tools) || tools.length > 2048 || !tools.every(validTool) || bytes(tools) > 8 * MiB)
    fail('Invalid or oversized tools list.')
  if (new Set(tools.map((t) => t.name)).size !== tools.length)
    fail('Duplicate tool names in one server catalog.')
  const all = total(tools)
  const readTools = tools.filter((t) => readonly(t.name, t))
  const kept = tools.filter((t) => !excluded(t.name, t, p))
  const rows = tools
    .map((t, i) => {
      const facts = inspectTool(t)
      return {
        number: i + 1,
        name: label(t.name, i + 1),
        tokens: bpe(JSON.stringify(project(t))),
        ...contribution(t),
        safeName: label(t.name, i + 1) === t.name,
        dangerous: t.annotations?.destructiveHint === true,
        mutation: risky(t.name, t),
        description: bpe(t.description || ''),
        schema: bpe(JSON.stringify(t.inputSchema)),
        readOnly: readonly(t.name, t),
        kept: !excluded(t.name, t, p),
        ...facts,
      }
    })
    .sort((a, b) => b.tokens - a.tokens || a.number - b.number)
  return {
    source,
    protocol,
    pages,
    tools: tools.length,
    tokens: all,
    readOnly: subset(all, readTools),
    selected: subset(all, kept),
    rows,
    flagged: rows.filter((x) => x.signals.length).length,
    combination: rows.some((x) => x.reads) && rows.some((x) => x.sends),
  }
}
export function manifest(data) {
  const tools = Array.isArray(data) ? data : (data?.result?.tools ?? data?.tools)
  if (!Array.isArray(tools)) fail('Manifest must contain a tools array.')
  if (data?.nextCursor != null || data?.result?.nextCursor != null)
    fail('Partial manifest. Collect all pages first.')
  return tools
}
