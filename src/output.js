import { bytes, obj } from './common.js'
import { redact, inspectValues } from './policy.js'

export const marker = '\n[… mcpbrake truncated the response. Narrow the request. …]'
export function prefix(s, n) {
  const b = Buffer.from(s)
  if (b.length <= n) return s
  let end = Math.max(n, 0)
  while (end && (b[end] & 0xc0) === 0x80) end--
  return b.subarray(0, end).toString()
}

// Preserve metadata and the advertised schema. Only a simple content:string
// mirror of a single text block can be edited without changing the result shape.
export function protectResult(result, info, cap) {
  if (!obj(result)) return { deny: 'invalid-result' }
  const before = bytes(result)
  const { content, structuredContent, ...other } = result
  const mirror = !!(
    info?.mirror &&
    Array.isArray(content) &&
    content.length === 1 &&
    content[0]?.type === 'text' &&
    typeof content[0].text === 'string' &&
    obj(structuredContent) &&
    Object.keys(structuredContent).length === 1 &&
    structuredContent.content === content[0].text
  )
  const pass = { value: result, before, after: before, actions: [] }
  const restricted = (rule) => ({ deny: rule, before, after: 0 })
  if (inspectValues(other)) return restricted('sensitive-metadata')
  if (
    !Array.isArray(content) ||
    content.some((b) => b?.type !== 'text' || typeof b.text !== 'string') ||
    (structuredContent !== undefined && !mirror)
  ) {
    if (before > cap) return restricted('oversize-opaque')
    if (inspectValues(result)) return restricted('sensitive-opaque')
    if (Array.isArray(content)) {
      const text = content
        .filter((b) => b?.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('')
      if (redact(text) !== text) return restricted('split-credential')
    }
    return pass
  }
  if (content.length > 4096) return restricted('too-many-blocks')
  const cleaned = []
  let changed = false
  for (const { text, ...fields } of content) {
    if (inspectValues(fields)) return restricted('sensitive-metadata')
    const safe = redact(text)
    changed ||= safe !== text
    cleaned.push({ ...fields, text: safe })
  }
  // Reject a credential assembled across text block boundaries. Replacing
  // individual fragments would be ambiguous when a schema is also present.
  const combined = cleaned.map((b) => b.text).join('')
  if (redact(combined) !== combined) return restricted('split-credential')
  const build = (blocks) => ({
    ...other,
    content: blocks,
    ...(mirror ? { structuredContent: { content: blocks[0].text } } : {}),
  })
  let value = build(cleaned)
  const afterRedaction = bytes(value)
  const actions = changed
    ? [{ action: 'redact', rule: 'credential', before, after: afterRedaction }]
    : []
  if (afterRedaction > cap) {
    if (!cleaned.length) return restricted('oversize-metadata')
    // Budget the entire serialized result, including mirrored fields, escaping
    // and the marker. Binary search over bytes avoids cutting UTF-8 sequences.
    const fit = (limit) => {
      let left = limit
      const out = []
      for (const b of cleaned) {
        const size = bytes(b.text)
        if (size > left) {
          out.push({ ...b, text: prefix(b.text, left) + marker })
          break
        }
        out.push(b)
        left -= size
      }
      return build(out)
    }
    let lo = 0,
      hi = Math.min(bytes(combined) - 1, cap),
      best = null
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2),
        candidate = fit(mid)
      if (bytes(candidate) <= cap) {
        best = candidate
        lo = mid + 1
      } else hi = mid - 1
    }
    if (!best) return restricted('oversize-metadata')
    value = best
    actions.push({
      action: 'truncate',
      rule: 'output-budget',
      before: afterRedaction,
      after: bytes(value),
    })
  }
  return { value, before, after: bytes(value), actions }
}
