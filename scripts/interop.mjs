import { Client as ClientV1 } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport as TransportV1 } from '@modelcontextprotocol/sdk/client/stdio.js'
import { Client as ClientV2 } from '@modelcontextprotocol/client'
import { StdioClientTransport as TransportV2 } from '@modelcontextprotocol/client/stdio'
import { strict as assert } from 'node:assert'
import { setTimeout as wait } from 'node:timers/promises'
import { resolve, join } from 'node:path'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { measure, project } from '../src/measure.js'
import { policy } from '../src/policy.js'
import { probe } from '../src/client.js'

const folder = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'interop-'))
const exe = resolve('node_modules/.bin/mcp-server-everything')
const cli = resolve('bin/mcpbrake.js'),
  observer = resolve('scripts/observe.mjs')
const env = { HOME: folder, PATH: process.env.PATH, TMPDIR: folder }
const slow = { name: 'trigger-long-running-operation', arguments: { duration: 0.6, steps: 3 } }
const fast = { name: 'get-sum', arguments: { a: 7, b: 5 } }
const long = { ...slow, arguments: { duration: 8, steps: 40 } }
const deadline = async (f, ms = 5000) => {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() >= end) throw Error('Expected notification deadline exceeded.')
    await wait(20)
  }
}
async function exercise(v) {
  const [C, T] = v === 2 ? [ClientV2, TransportV2] : [ClientV1, TransportV1]
  const file = join(folder, 'events' + v)
  fs.writeFileSync(file, '')
  const count = (key) =>
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((e) => e === key).length
  const direct = await probe([exe], { env, mode: v === 2 ? 'modern' : 'legacy', timeout: 6000 })
  const catalog = measure(direct.tools, policy({ 'read-only': true }))
  let refresh = null,
    reason = null
  const sdk = new C(
    { name: 'brake-compat', version: '1.0.0' },
    {
      ...(v === 2 ? { versionNegotiation: { mode: 'auto' } } : {}),
      capabilities: {},
      listChanged: {
        tools: {
          autoRefresh: true,
          debounceMs: 0,
          onChanged: (err, tools) => {
            refresh = tools
            reason = err
          },
        },
      },
    },
  )
  const transport = new T({
    command: process.execPath,
    args: [cli, 'wrap', '--timeout', '2400', '--read-only', '--', process.execPath, observer, file, exe],
    env,
    cwd: folder,
    stderr: 'pipe',
  })
  const call = (params, opts) =>
    v === 2 ? sdk.callTool(params, opts) : sdk.callTool(params, undefined, opts)
  try {
    await sdk.connect(transport)
    if (v === 2) {
      assert.equal(sdk.getProtocolEra(), 'modern')
      assert.equal(sdk.getNegotiatedProtocolVersion(), '2026-07-28')
    }
    const inventory = await sdk.listTools()
    const current = measure(inventory.tools, policy())
    const wire = await probe([process.execPath, cli, 'wrap', '--read-only', '--', exe], {
      env,
      mode: v === 2 ? 'modern' : 'legacy',
      timeout: 6000,
    })
    const w = measure(wire.tools, policy())
    assert.equal(w.tokens, catalog.readOnly.tokens)
    assert.deepEqual(inventory.tools.map(project), wire.tools.map(project))
    console.log('Wire tokens', w.tokens, 'SDK reserialized', current.tokens, 'equal parsed projections')
    assert.equal(current.tools, catalog.readOnly.tools)
    assert.ok(count(v === 2 ? 'in server/discover' : 'in initialize'))
    console.log(
      'SDK',
      v,
      direct.protocol,
      'Everything',
      catalog.tools,
      '->',
      current.tools,
      'tools,',
      catalog.tokens,
      '->',
      w.tokens,
      'tokens',
    )
    const order = []
    const a = call(slow).then((r) => {
      order.push(1)
      return r
    })
    await wait(40)
    const b = call(fast).then((r) => {
      order.push(2)
      return r
    })
    const [l, f] = await Promise.all([a, b])
    assert.ok(!l.isError && !f.isError)
    assert.ok(JSON.stringify(f.content).includes('12'))
    assert.deepEqual(order, [2, 1])
    console.log('Out-of-order replies OK: [2, 1]')
    const initCount = count('in tools/list')
    await call({ name: 'trigger-list-changed', arguments: { list: 'tools' } })
    await deadline(() => refresh !== null || reason)
    assert.ok(!reason)
    assert.equal(refresh.length, current.tools)
    assert.ok(count('out notifications/tools/list_changed') > 0)
    assert.ok(count('in tools/list') > initCount)
    console.log('List change and filtered refresh OK, subscriptions', count('in subscriptions/listen'))
    let updates = 0
    const cancel = new AbortController()
    const before = count('in notifications/cancelled')
    const task = call(long, {
      signal: cancel.signal,
      onprogress: () => {
        updates++
      },
    }).then(
      () => false,
      () => true,
    )
    await deadline(() => updates > 0)
    cancel.abort(new Error('test cancelled'))
    assert.ok(await task)
    await deadline(() => count('in notifications/cancelled') > before)
    await wait(180)
    const after = count('out notifications/progress')
    await wait(430)
    assert.equal(count('out notifications/progress'), after)
    console.log('Client cancellation reached upstream, progress stopped')
    const c = count('in notifications/cancelled')
    const start = performance.now()
    const result = await call(long, { timeout: 7500, onprogress: () => {} }).then(
      () => ({}),
      (e) => e,
    )
    assert.equal(result.code, -41001)
    assert.ok(count('in notifications/cancelled') > c)
    console.log(
      'Proxy timeout sent cancellation upstream after',
      Math.round(performance.now() - start),
      'ms',
    )
    assert.equal(
      (await call({ name: 'echo', arguments: { message: 'check' } })).content[0].text,
      'Echo: check',
    )
    assert.equal(count('invalid frame'), 0)
    console.log('Post-cancel request passed')
  } finally {
    await sdk.close()
  }
}
try {
  for (const v of [1, 2]) await exercise(v)
  console.log('PASS official SDKs')
} finally {
  fs.rmSync(folder, { recursive: true, force: true })
}
