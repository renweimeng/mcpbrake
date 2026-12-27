import test from 'node:test'
import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { inspectValues, pathReason, metadata } from '../src/policy.js'
import { protectResult } from '../src/output.js'
import { Client } from '../src/client.js'
import { openLog } from '../src/common.js'

test('encoded UTF-8, slash variants, invisible marks and repeated escaping normalize first', () => {
  for (const path of [
    '.e\u200bnv',
    'repo\u2215.ssh\u2044notes',
    'repo\u29f8.aws/config',
    'repo／．ｅｎｖ',
    'file:///repo/.e%e2%80%8bnv',
    '%25252eenv',
    'notes%00.txt',
    '%25E2%2588%2595%252Essh/id',
    '.%EF%BB%BFenv',
  ]) {
    assert.ok(pathReason(path, 'path'))
  }
  assert.equal(pathReason('public/docs/index.txt', 'path'), null)
})
test('opaque dissimilar structures cannot lose a field to satisfy output limits', () => {
  const info = metadata({
    outputSchema: { type: 'object', properties: { content: { type: 'string' } } },
  })
  const r = {
    content: [{ type: 'text', text: 'b'.repeat(1400) }],
    structuredContent: { content: 'different' },
  }
  assert.equal(protectResult(r, info, 512).deny, 'oversize-opaque')
  assert.equal(r.content[0].text.length, 1400)
  const parts = {
    content: [
      { type: 'text', text: 'sk-' },
      { type: 'text', text: 'q'.repeat(24) },
    ],
    structuredContent: { items: [] },
  }
  assert.equal(protectResult(parts, info, 512).deny, 'split-credential')
})
test('bounded inspection for untrusted nested inputs', () => {
  let t = {}
  for (let i = 0; i < 60; i++) t = { entry: t }
  assert.equal(inspectValues(t), 'inspection-limit')
  assert.equal(inspectValues({ normal: { list: [1, 2] } }), null)
})
test('existing multi-linked and nonprivate logs cannot be appended', (t) => {
  const d = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'log-perm-'))
  t.after(() => fs.rmSync(d, { recursive: true, force: true }))
  const a = join(d, 'audit')
  fs.writeFileSync(a, '', { mode: 0o600 })
  fs.chmodSync(a, 0o644)
  assert.throws(() => openLog(a))
  fs.chmodSync(a, 0o600)
  fs.linkSync(a, join(d, 'other'))
  assert.throws(() => openLog(a))
})
test('real Filesystem link to a sensitive substitute is denied before the server can read it', async (t) => {
  const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'brake-link-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const dest = join(root, '.env'),
    link = join(root, 'public.txt'),
    log = join(root, 'audit.jsonl')
  fs.writeFileSync(dest, 'do-not-share')
  fs.symlinkSync(dest, link)
  const client = new Client(
    [
      process.execPath,
      resolve('bin/mcpbrake.js'),
      'wrap',
      '--read-only',
      '--audit-log',
      log,
      '--',
      process.env.MCPBRAKE_TEST_FILESYSTEM || resolve('node_modules/.bin/mcp-server-filesystem'),
      root,
    ],
    { env: { HOME: root } },
  )
  try {
    await client.start('modern')
    await client.list()
    const reply = await client.request('tools/call', {
      name: 'read_text_file',
      arguments: { path: link },
    })
    assert.equal(reply.error?.data.rule, 'sensitive-link')
    assert.doesNotMatch(JSON.stringify(reply), /\.env|do-not-share|public\.txt/)
    const trace = fs.readFileSync(log, 'utf8')
    assert.doesNotMatch(trace, /\.env|do-not-share|public\.txt/)
    assert.ok(!trace.includes(root))
  } finally {
    await client.close()
  }
})
