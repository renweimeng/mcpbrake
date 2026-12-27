import { strict as assert } from 'node:assert'
import test from 'node:test'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { audit } from '../src/audit.js'
import { policy } from '../src/policy.js'
import { events } from '../src/events.js'
import { render, save } from '../src/view/index.js'

const temp = (t) => {
  const base = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'brake-view-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  return base
}
test('private HTML never embeds descriptions, schema fields, original command arguments or raw log records', async (t) => {
  const d = temp(t),
    file = join(d, 'tools'),
    log = join(d, 'events')
  fs.writeFileSync(
    file,
    JSON.stringify([
      {
        name: 'read_docs',
        description: 'PRIVATE_TEXT',
        inputSchema: { type: 'object', properties: { PRIVATE_FIELD: { type: 'string' } } },
      },
    ]),
  )
  fs.writeFileSync(
    log,
    JSON.stringify({
      format: 'mcpbrake/1',
      action: 'deny',
      rule: 'PRIVATE_RULE',
      tool: 'read_docs',
      before: 5,
      after: 0,
      time: new Date().toISOString(),
      arguments: 'PRIVATE_ARGS',
    }) + '\nINVALID\n',
  )
  const r = await audit({ manifest: [file], 'audit-log': log }, [], policy())
  assert.equal(r.runtime.invalid, 1)
  assert.equal(r.runtime.counts.deny, 1)
  const html = render(r)
  assert.doesNotMatch(html, /PRIVATE_|INVALID|inputSchema/)
  assert.match(html, /read_docs/)
  const share = render(r, true)
  assert.doesNotMatch(share, /PRIVATE_|read_docs|inputSchema|"runtime":|"sources":|\.jsonl/)
  assert.ok(share.includes('save') && share.includes('Save PNG'))
})
test('exclusive 0600 creation and aggregate-only entry point', async (t) => {
  const d = temp(t),
    file = join(d, 'report.html')
  const r = await audit({ config: [join(d, 'missing')] }, [], policy())
  save(file, r, true)
  assert.ok(fs.readFileSync(file, 'utf8').includes('unmetered'))
  assert.throws(() => save(file, r), /exists/)
  assert.throws(() => save(join(d, 'invalid.txt'), r), /filename/)
  assert.equal(fs.statSync(file).mode & 0o077, 0)
  assert.throws(() => events(join(d, 'missing')), /Cannot open/)
})
test('policy builder can represent an empty explicit allowlist', (t) => {
  const f = join(temp(t), 'policy.json')
  fs.writeFileSync(f, '{"only":[]}')
  assert.equal(policy({ policy: f }).only.size, 0)
})
