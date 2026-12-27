import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { Client } from '../src/client.js'
import { measure } from '../src/measure.js'
import { policy } from '../src/policy.js'
import { bytes, modern, legacy } from '../src/common.js'

const cli = resolve('bin/mcpbrake.js')
const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'brake-e2e-'))
const home = join(root, 'home'),
  sandbox = join(root, 'workspace')
for (const dir of [home, sandbox]) fs.mkdirSync(dir, { mode: 0o700 })
const env = {
  HOME: home,
  TMPDIR: root,
  PATH: process.env.PATH,
  MEMORY_FILE_PATH: join(root, 'memory.jsonl'),
}
const log = join(root, 'audit.jsonl')
const secret = 'sk-' + 'test-only-' + randomBytes(14).toString('hex')
const short = join(sandbox, 'LICENSE'),
  long = join(sandbox, 'manual.md'),
  envFile = join(sandbox, '.env'),
  write = join(sandbox, 'blocked.txt')
const license = fs.readFileSync('LICENSE', 'utf8')
fs.writeFileSync(short, license)
fs.writeFileSync(
  long,
  secret +
    '\n' +
    fs.readFileSync('node_modules/@modelcontextprotocol/server-filesystem/README.md', 'utf8'),
)
fs.writeFileSync(envFile, secret)
const commands = {
  filesystem: [resolve('node_modules/.bin/mcp-server-filesystem'), sandbox],
  memory: [resolve('node_modules/.bin/mcp-server-memory')],
}
const pass = ['--pass-env', 'MEMORY_FILE_PATH']
const wrapped = (name, opts) => [
  process.execPath,
  cli,
  'wrap',
  ...pass,
  ...opts,
  '--',
  ...commands[name],
]
async function use(command, mode, fn) {
  const c = new Client(command, { env, timeout: 7000 })
  try {
    const negotiated = await c.start(mode)
    assert.equal(negotiated, mode === 'legacy' ? legacy : modern)
    return await fn(c, negotiated)
  } finally {
    await c.close()
  }
}
function denied(msg, rule) {
  assert.equal(msg.error?.code, -41001)
  assert.equal(msg.error.data.rule, rule)
}
function run(args) {
  const child = spawnSync(process.execPath, [cli, 'audit', ...args, '--json'], {
    cwd: home,
    env,
    encoding: 'utf8',
    timeout: 18000,
  })
  assert.equal(child.status, 0)
  assert.equal(child.stderr.length, 0)
  return JSON.parse(child.stdout)
}
const results = []
const preview = process.argv.includes('--preview')
if (preview) fs.mkdirSync('.private', { recursive: true })
try {
  for (const name of ['filesystem', 'memory']) {
    const command = commands[name]
    for (const mode of ['modern', 'legacy']) {
      const base = await use(command, mode, async (c, protocol) => {
        const { tools, pages } = await c.list()
        if (preview && mode === 'modern')
          fs.writeFileSync('.private/' + name + '.json', JSON.stringify({ tools }), { mode: 0o600 })
        return measure(tools, policy({ 'read-only': true }), 'probe', protocol, pages)
      })
      const subset = await use(
        wrapped(name, ['--read-only', '--max-output', '4096', '--audit-log', log]),
        mode,
        async (c) => {
          const { tools } = await c.list()
          const trimmed = measure(tools, policy())
          assert.equal(trimmed.tokens, base.readOnly.tokens)
          assert.ok(trimmed.tokens < base.tokens)
          assert.deepEqual(
            trimmed.rows.map((t) => t.name),
            base.rows.filter((t) => t.readOnly).map((t) => t.name),
          )
          if (name === 'filesystem') {
            const read = (path, id) =>
              c.request('tools/call', { name: 'read_text_file', arguments: { path } }, id)
            const [good, bad, large] = await Promise.all([
              read(short, '41'),
              read(envFile, 41),
              read(long, 42),
            ])
            assert.equal(good.id, '41')
            assert.equal(bad.id, 41)
            assert.equal(good.result?.content[0].text, license)
            denied(bad, 'sensitive-path')
            const doc = large.result
            assert.ok(doc, 'Long official README should fit after guarded truncation')
            assert.ok(!JSON.stringify(doc).includes(secret))
            assert.ok(doc.content[0].text.includes('[REDACTED]'))
            assert.ok(doc.content[0].text.includes('mcpbrake truncated'))
            assert.equal(doc.structuredContent.content, doc.content[0].text)
            assert.ok(bytes(doc) <= 4096)
            denied(
              await c.request('tools/call', {
                name: 'write_file',
                arguments: { path: write, content: 'denied' },
              }),
              'read-only',
            )
            assert.ok(!fs.existsSync(write))
            console.log(
              mode,
              'Filesystem read OK, sensitive path + hidden write denied, mirrored output',
              bytes(doc),
              'bytes',
            )
          } else {
            const graph = await c.request('tools/call', { name: 'read_graph', arguments: {} })
            assert.deepEqual(graph.result?.structuredContent?.entities, [])
            denied(
              await c.request('tools/call', { name: 'delete_entities', arguments: { entityNames: [] } }),
              'read-only',
            )
            console.log(mode, 'Memory graph OK, hidden mutation denied')
          }
          return trimmed
        },
      )
      console.log(
        name,
        base.protocol,
        base.tools,
        'tools',
        base.tokens,
        '->',
        subset.tools,
        subset.tokens,
        'tokens',
        base.readOnly.percent + '% smaller',
      )
      results.push({ name, protocol: base.protocol, full: base.tokens, trimmed: subset.tokens })
    }
  }
  const ruleFile = join(root, 'policy.json')
  fs.writeFileSync(
    ruleFile,
    JSON.stringify({
      only: ['read_text_file', 'list_directory', 'get_file_info'],
      drop: ['get_file_info'],
    }),
  )
  await use(
    wrapped('filesystem', [
      '--policy',
      ruleFile,
      '--only',
      'read_text_file,list_directory,write_file',
      '--drop',
      'list_directory',
    ]),
    'modern',
    async (c) => {
      const { tools } = await c.list()
      const one = measure(tools, policy())
      assert.equal(one.tools, 1)
      assert.equal(one.rows[0].name, 'read_text_file')
      denied(
        await c.request('tools/call', { name: 'list_directory', arguments: { path: sandbox } }),
        'drop',
      )
      denied(
        await c.request('tools/call', {
          name: 'write_file',
          arguments: { path: write, content: 'denied' },
        }),
        'only',
      )
      console.log('Combined file and CLI policy:', one.tokens, 'tokens, direct calls blocked')
    },
  )
  await use(wrapped('filesystem', ['--audit-log', log]), 'auto', async (c) => {
    await c.list()
    denied(
      await c.request('tools/call', {
        name: 'write_file',
        arguments: { path: write, content: 'denied' },
      }),
      'mutation',
    )
    denied(
      await c.request('tools/call', {
        name: 'search_files',
        arguments: { path: sandbox, pattern: secret },
      }),
      'credential',
    )
    assert.ok(!fs.existsSync(write))
    console.log('Default policy: write + credential denied')
  })
  const raw = fs.readFileSync(log, 'utf8')
  assert.equal(fs.statSync(log).mode & 0o777, 0o600)
  for (const value of [secret, root, license, '.env', 'manual.md', 'blocked.txt'])
    assert.ok(!raw.includes(value))
  const records = raw
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  for (const a of ['allow', 'deny', 'redact', 'truncate', 'filter'])
    assert.ok(records.some((r) => r.action === a))
  console.log('Private append log: mode 0600,', records.length, 'records, no payloads or paths')
  const call = spawnSync(
    process.execPath,
    [cli, 'audit', '--probe', '--read-only', '--json', '--', ...commands.filesystem],
    { env, cwd: home, timeout: 18000, encoding: 'utf8' },
  )
  assert.equal(call.status, 0)
  const m = JSON.parse(call.stdout)
  assert.equal(m.summary.selected, results[0].trimmed)
  assert.equal(m.summary.tokens, results[0].full)
  console.log('CLI probe matches the independent wrapped catalog')
  const file = join(root, 'tools.json')
  await use(commands.memory, 'modern', async (c) => {
    fs.writeFileSync(file, JSON.stringify(await c.list()))
  })
  assert.equal(run(['--manifest', file]).summary.tokens, results[2].full)
  console.log('Offline manifest matches live Memory')
  if (preview) fs.writeFileSync('.private/events.jsonl', raw, { mode: 0o600 })
  console.log('PASS official end-to-end checks')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
