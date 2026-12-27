import test from 'node:test'
import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  pathReason,
  inspectCall,
  inspectValues,
  policy,
  readonly,
  metadata,
  redact,
} from '../src/policy.js'
import { protectResult } from '../src/output.js'
import { openLog, bytes } from '../src/common.js'

test('sensitive paths, encoded separators, nested lists and parent references', () => {
  for (const path of [
    '.env.production',
    '~/.ssh/config',
    'folder/.aws/credentials',
    'file:///%2eenv',
    '..%252Fetc',
    'C:\\repo\\.env.local',
    'folder/../file',
    '/root/.kube/config',
  ]) {
    assert.ok(pathReason(path))
    assert.ok(inspectCall({ name: 'read_text_file', arguments: { paths: [{ path }] } }, null, policy()))
  }
  assert.equal(pathReason('myfile.env.example.md'), null)
  assert.equal(pathReason('README.md'), null)
})
test('read-only requires a positive hint with no conflicting mutating action', () => {
  const info = { annotations: { readOnlyHint: true } }
  assert.equal(readonly('read_graph', info), true)
  for (const name of ['write_file', 'deleteDirectory', 'run_shell', 'repo.push'])
    assert.equal(readonly(name, info), false)
  assert.equal(readonly('get_value'), false)
  assert.equal(inspectCall({ name: 'read_graph' }, null, policy({ 'read-only': true })), 'read-only')
})
test('secret matches are redacted on outputs and denied in nested input', () => {
  const secret = 'sk-' + 'test'.repeat(8)
  for (const s of [secret, 'Bearer ' + secret, 'password=not-a-real-key']) {
    assert.notEqual(redact(s), s)
    assert.equal(inspectValues({ obj: [s] }), 'credential')
  }
  assert.equal(inspectValues({ values: [{ access_token: 'sample' }] }), 'credential')
})
test('UTF-8, escapes, multi-block and marker count towards final cap', () => {
  const large = '👋世界\\\n"'.repeat(500)
  const r = protectResult(
    {
      content: [
        { type: 'text', text: 'hello' },
        { type: 'text', text: large },
      ],
    },
    null,
    512,
  )
  assert.ok(bytes(r.value) <= 512)
  assert.equal(r.value.content[0].text, 'hello')
  assert.match(r.value.content[1].text, /mcpbrake truncated/)
  assert.doesNotMatch(r.value.content[1].text, /\ufffd/)
})
test('structured mirrors are trimmed together, restricted schemas are denied', () => {
  const text = 'token=private\n' + 'a'.repeat(6000)
  const r = { content: [{ type: 'text', text }], structuredContent: { content: text } }
  const tool = { outputSchema: { type: 'object', properties: { content: { type: 'string' } } } }
  const result = protectResult(r, metadata(tool), 512)
  assert.deepEqual(
    result.actions.map((a) => a.action),
    ['redact', 'truncate'],
  )
  assert.equal(result.value.structuredContent.content, result.value.content[0].text)
  assert.doesNotMatch(JSON.stringify(result.value), /private/)
  tool.outputSchema.properties.content.minLength = 6000
  assert.equal(protectResult(r, metadata(tool), 512).deny, 'oversize-opaque')
})
test('opaque payloads and secrets across blocks are rejected intact', () => {
  const mixed = { content: [{ type: 'image', data: 'A'.repeat(1200), mimeType: 'image/png' }] }
  assert.equal(protectResult(mixed, null, 512).deny, 'oversize-opaque')
  assert.equal(
    protectResult({ content: [], structuredContent: { password: 'sample' } }, null, 512).deny,
    'sensitive-opaque',
  )
  assert.equal(
    protectResult(
      {
        content: [
          { type: 'text', text: 'sk-' },
          { type: 'text', text: 'x'.repeat(22) },
        ],
      },
      null,
      512,
    ).deny,
    'split-credential',
  )
})
test('log refuses links and existing unrelated files and appends privately', (t) => {
  const d = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'brake-log-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  const f = join(d, 'record'),
    other = join(d, 'existing'),
    link = join(d, 'link')
  fs.writeFileSync(other, 'do not modify', { mode: 0o600 })
  fs.symlinkSync(other, link)
  assert.throws(() => openLog(other))
  assert.throws(() => openLog(link))
  assert.equal(fs.readFileSync(other, 'utf8'), 'do not modify')
  for (let i = 0; i < 2; i++) {
    const log = openLog(f)
    log('secret\\nname', 'deny', 'mutation', 12, 0)
    log.close()
  }
  const text = fs.readFileSync(f, 'utf8')
  assert.equal(text.trim().split('\n').length, 2)
  assert.doesNotMatch(text, /secret/)
  assert.equal(fs.statSync(f).mode & 0o777, 0o600)
})
