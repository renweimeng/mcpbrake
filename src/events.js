import { obj, fail, MiB, readLocal, label } from './common.js'

const rules = new Set(
  (
    'call result mutation only drop read-only approved-once tool-policy credential path-traversal ' +
    'sensitive-path sensitive-link upstream inspection-limit sensitive-message sensitive-metadata output-budget ' +
    'too-many-blocks sensitive-result sensitive-error request-timeout sensitive-opaque split-credential oversize-opaque ' +
    'oversize-metadata invalid-result catalog-changed sensitive-list invalid-list invalid-tool tool-limit inflight-limit'
  ).split(' '),
)
export function events(path) {
  if (!path) return null
  let raw
  try {
    raw = readLocal(path, 16 * MiB)
  } catch {
    fail('Cannot open the event log. Use a local UTF-8 log up to 16 MiB.')
  }
  const counts = { allow: 0, deny: 0, redact: 0, truncate: 0, filter: 0, error: 0 }
  let invalid = 0,
    total = 0
  const rows = []
  for (const s of raw.split('\n')) {
    if (!s.trim()) continue
    if (s.length > 4096) {
      invalid++
      continue
    }
    try {
      const m = JSON.parse(s)
      if (
        !obj(m) ||
        m.format !== 'mcpbrake/1' ||
        typeof m.action !== 'string' ||
        !Object.hasOwn(counts, m.action) ||
        ![m.before, m.after].every((b) => Number.isSafeInteger(b) && b >= 0 && b < 16 * MiB) ||
        typeof m.time !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d\d\dZ$/.test(m.time)
      )
        throw Error()
      counts[m.action]++
      total++
      rows.push({
        number: total,
        time: m.time.slice(11, 19),
        tool: label(m.tool),
        action: m.action,
        rule: rules.has(m.rule) ? m.rule : 'other',
        before: m.before,
        after: m.after,
      })
      if (rows.length > 500) rows.shift()
    } catch {
      invalid++
    }
  }
  return { counts, rows: rows.reverse(), total, invalid }
}
