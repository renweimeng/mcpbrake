import { events } from './events.js'
import { scanConfigs } from './config.js'
import { probe } from './client.js'
import { jsonLocal, fail, positive } from './common.js'

export async function audit(args, command, policy) {
  const start = performance.now()
  const sources = []
  const { measure, manifest } = args.probe || args.manifest ? await import('./measure.js') : {}
  const configs = scanConfigs(args.config ?? [], args.probe || args.manifest ? [] : undefined)
  for (const path of args.manifest || []) sources.push(measure(manifest(jsonLocal(path)), policy))
  if (args.probe) {
    const mode = args.protocol ?? 'auto'
    if (!['auto', 'modern', 'legacy'].includes(mode)) fail('Protocol must be auto, modern or legacy.')
    const timeout = positive(args.timeout ?? 6000, 250, 30000)
    const r = await probe(command, { mode, timeout, pass: args['pass-env'] || [] })
    sources.push(measure(r.tools, policy, 'probe', r.protocol, r.pages))
  }
  const summary = {
    sources: sources.length,
    tools: 0,
    tokens: 0,
    readOnly: 0,
    selected: 0,
    readOnlyTools: 0,
    kept: 0,
    flagged: 0,
    combination: false,
  }
  let reads = false,
    sends = false
  for (const m of sources) {
    for (const k of ['tools', 'tokens', 'flagged']) summary[k] += m[k]
    summary.readOnly += m.readOnly.tokens
    summary.selected += m.selected.tokens
    summary.readOnlyTools += m.readOnly.tools
    summary.kept += m.selected.tools
    reads ||= m.rows.some((x) => x.reads)
    sends ||= m.rows.some((x) => x.sends)
  }
  summary.combination = reads && sends
  return {
    version: 1,
    tokenizer: 'o200k_base',
    configs,
    runtime: events(args['audit-log']),
    sources,
    summary,
    elapsedMs: Math.round(performance.now() - start),
  }
}
export function aggregate(r) {
  return {
    version: 1,
    redacted: true,
    tokenizer: r.tokenizer,
    configs: { counts: r.configs.counts },
    runtime: r.runtime
      ? { counts: r.runtime.counts, total: r.runtime.total, invalid: r.runtime.invalid }
      : null,
    summary: r.summary,
    elapsedMs: r.elapsedMs,
  }
}
export function terminal(r, safe = false) {
  const c = r.configs.counts,
    s = r.summary
  const lines = [`mcpbrake  /  ${safe ? 'AGGREGATES' : 'LOCAL AUDIT'}  ·  ${r.elapsedMs} ms`]
  const num = (n) => n.toLocaleString('en-US')
  if (c.locations) {
    lines.push(
      `${c.parsed}/${c.found} files parsed · ${c.locations} locations · ${c.unreadable} unavailable · ${c.entries} entries (${c.stdio} stdio, ${c.remote} remote, ${c.invalid} invalid)`,
    )
    if (Object.keys(c.flags).length)
      lines.push(
        Object.entries(c.flags)
          .map(([k, v]) => k + ' ' + v)
          .join(' · '),
      )
    if (!safe)
      for (const [i, file] of r.configs.files.entries()) {
        if (file.status !== 'parsed')
          lines.push(`  ${i + 1} ${file.client} · ${file.status} · check encoding, permissions or size`)
        for (const e of file.entries || [])
          lines.push(
            `  ${i + 1}.${e.number} ${file.client} / ${e.scope} / ${e.kind} · ${e.flags.join(' · ') || 'no static flags'} ${e.fields.join(',')}`.trimEnd(),
          )
      }
    lines.push('Configured entries are unmetered. No config command was launched.')
  }
  if (s.sources) {
    lines.push(
      `${num(s.tools)} tools from ${s.sources} catalogs · ${num(s.tokens)} tokens if fully loaded (o200k_base)`,
    )
    const diff = (n, k) =>
      `${k} tools · ${num(n)} tokens · ${num(s.tokens - n)} fewer (${s.tokens ? (((s.tokens - n) * 100) / s.tokens).toFixed(1) : '0'}%)`
    lines.push(
      '  Read-only  ' + diff(s.readOnly, s.readOnlyTools),
      '  Selected   ' + diff(s.selected, s.kept),
    )
    lines.push(
      `${s.flagged} definitions with language warnings · read + outbound capability ${s.combination ? 'present (review scope)' : 'not observed'}`,
    )
    if (!safe)
      for (const [i, m] of r.sources.entries()) {
        lines.push(
          `Catalog ${i + 1} · ${m.protocol || 'local manifest'} · ${m.pages} page(s) · ${num(m.tokens)} tokens`,
        )
        for (const t of m.rows)
          lines.push(
            `  ${num(t.tokens).padStart(6)}  ${t.kept ? 'keep' : 'drop'}  ${t.name}  ${t.readOnly ? 'read' : ''} ${t.signals.join(' ')}`.trimEnd(),
          )
      }
    lines.push('Estimate for eager schema loading. Deferred discovery and actual billing differ.')
  }
  if (r.runtime)
    lines.push(
      'Guard log · ' +
        Object.entries(r.runtime.counts)
          .map(([k, v]) => k + ' ' + v)
          .join(' · ') +
        ' · invalid ' +
        r.runtime.invalid,
    )
  if (!s.sources)
    lines.push(
      'Measure a reviewed command with mcpbrake audit --probe -- <server> [args] or import --manifest tools.json.',
    )
  lines.push('Prefix your trusted server command with: mcpbrake wrap --read-only --')
  return lines.join('\n')
}
