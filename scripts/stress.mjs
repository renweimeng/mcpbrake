import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client, paramsFor } from '../src/client.js'
import { policy } from '../src/policy.js'
import { measure } from '../src/measure.js'
import { launch, frames } from '../src/wire.js'
import { MiB, modern } from '../src/common.js'

const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'stress-'))
const env = { HOME: root, PATH: process.env.PATH, TMPDIR: root }
const cli = resolve('bin/mcpbrake.js'),
  node = process.execPath
const wrap = (exe, flags = []) => [node, cli, 'wrap', ...flags, '--', ...exe]
const everything = resolve('node_modules/.bin/mcp-server-everything')
const cwd = process.cwd()
function rss(pid) {
  try {
    return Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync('/proc/' + pid + '/status', 'utf8'))[1])
  } catch {
    return 0
  }
}
function closed(pid) {
  try {
    process.kill(pid, 0)
  } catch (e) {
    return e.code === 'ESRCH'
  }
  return false
}
function abortTest(input, child) {
  const out = spawnSync(node, [cli, 'wrap', '--', node, '-e', child], {
    input,
    env,
    cwd: root,
    encoding: 'utf8',
    timeout: 5500,
  })
  assert.equal(out.status, 1)
  assert.equal(out.stdout, '')
  assert.match(out.stderr, /^mcpbrake: /)
  assert.doesNotMatch(out.stderr, /private-marker|stack|\/tmp\//i)
}
async function stress() {
  const active = launch(wrap([everything], ['--max-output', '524288']), [], env)
  const out = frames(active.child.stdout)
  let high = 0,
    peak = 0,
    sent = 0,
    received = 0,
    raw = 0
  const id = active.child.pid
  const sample = setInterval(() => {
    peak = Math.max(peak, rss(id))
  }, 20)
  const deadline = setTimeout(() => active.signal('SIGTERM'), 35000)
  try {
    await active.send({
      jsonrpc: '2.0',
      id: 'discover',
      method: 'server/discover',
      params: paramsFor(modern),
    })
    const hello = (await out.next()).value
    assert.ok(hello.result?.supportedVersions.includes(modern))
    const childId = Number(
      fs
        .readFileSync('/proc/' + id + '/task/' + id + '/children', 'utf8')
        .trim()
        .split(' ')[0],
    )
    assert.ok(childId)
    const text = fs.readFileSync('LICENSE', 'utf8').repeat(160)
    const n = 96
    const begin = performance.now()
    const sending = (async () => {
      for (let i = 0; i < n; i++) {
        await active.send({
          jsonrpc: '2.0',
          id: i,
          method: 'tools/call',
          params: paramsFor(modern, { name: 'echo', arguments: { message: text } }),
        })
        sent++
        high = Math.max(high, sent - received)
      }
    })()
    await sleep(600)
    const pending = sent
    assert.ok(pending < n, 'Pausing reader must slow a sustained sender.')
    const seen = new Set()
    while (received < n) {
      const { value: m, done } = await out.next()
      assert.equal(done, false)
      if ('method' in m) continue
      assert.ok(Number.isInteger(m.id) && !seen.has(m.id))
      assert.ok(m.result?.content?.[0]?.text === 'Echo: ' + text)
      raw += Buffer.byteLength(m.result.content[0].text)
      seen.add(m.id)
      received++
    }
    await sending
    console.log(
      'Everything slow-consumer run:',
      received,
      'replies,',
      raw,
      'payload bytes,',
      Math.round(performance.now() - begin),
      'ms',
    )
    console.log(
      '600ms pause accepted',
      pending,
      'of',
      n,
      'sends, peak outstanding',
      high,
      'peak wrapper RSS',
      (peak / 1024).toFixed(2),
      'MiB',
    )
    const done = await active.stop()
    assert.equal(done.code, 0)
    assert.ok(closed(id) && closed(childId))
    console.log('Wrapper and its upstream PID exited cleanly')
  } finally {
    clearInterval(sample)
    clearTimeout(deadline)
    await active.stop()
  }
}
try {
  const c = new Client(wrap([node, resolve('scripts/paged.mjs')], ['--read-only']), { env })
  try {
    await c.start('legacy')
    const a = await c.request('tools/list')
    assert.deepEqual(a.result.tools, [])
    assert.equal(a.result.nextCursor, 'read')
    const b = await c.list()
    assert.equal(b.pages, 2)
    assert.equal(b.tools.length, 10)
    assert.equal(measure(b.tools, policy()).tokens, 2021)
    console.log('SDK repagination of Filesystem: 0 then 10 tools, cursor preserved, 2021 tokens')
  } finally {
    await c.close()
  }
  const drain = 'process.stdin.resume()'
  for (const input of [
    'private-marker\n',
    Buffer.from([0xfe, 0x0a]),
    '{"jsonrpc":',
    'z'.repeat(8 * MiB + 1) + '\n',
    '[]\n',
  ])
    abortTest(input, drain)
  abortTest('', "console.error('private-marker');process.exit(17)")
  abortTest('', "process.stdout.write('private-marker\\n')")
  abortTest('', "process.stdout.write('{')")
  abortTest('', "process.stdout.write('x'.repeat(8*1024*1024+1)+'\\n')")
  console.log('PASS 9 invalid frame / closure / crash cases with sanitized diagnostics')
  await stress()
  console.log('PASS transport stress')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}
