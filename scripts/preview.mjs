import { audit } from '../src/audit.js'
import { policy } from '../src/policy.js'
import { render } from '../src/view/index.js'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { measure, project, selectedTokens, bpe } from '../src/measure.js'
const files = ['.private/filesystem.json', '.private/memory.json']
const r = await audit(
  { 'audit-log': '.private/events.jsonl', manifest: files },
  [],
  policy({ 'read-only': true }),
)
for (const [g, file] of files.entries()) {
  const { tools } = JSON.parse(fs.readFileSync(file, 'utf8'))
  const rows = measure(tools, policy()).rows
  const count = g === 1 ? 512 : 128
  for (let i = 0; i < count; i++) {
    const mask = g === 1 ? i : (i * 103079) % 262144
    const direct = tools.filter((_, k) => mask & (1 << k))
    const value = selectedTokens(rows.filter((t) => mask & (1 << (t.number - 1))))
    assert.equal(value, direct.length ? bpe(JSON.stringify(direct.map(project))) : 0)
  }
  console.log(count, 'subsets matched direct encoding')
  r.sources[g].reference = ['Filesystem', 'Memory'][g]
}
// Preserve event order without publishing the clock time of the test run.
for (const event of r.runtime.rows) event.time = '#' + event.number
fs.writeFileSync('docs/preview.html', render(r))
fs.writeFileSync('docs/share.html', render(r, true))
console.log(
  'Actual catalogs',
  r.summary.tools,
  'tools',
  r.summary.tokens,
  '->',
  r.summary.selected,
  'actions',
  r.runtime.counts,
)
