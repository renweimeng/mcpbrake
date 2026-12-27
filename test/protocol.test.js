import test from 'node:test'
import { strict as assert } from 'node:assert'
import { Readable } from 'node:stream'
import { frames } from '../src/wire.js'
import { Bridge } from '../src/bridge.js'
import { policy } from '../src/policy.js'
import { Client } from '../src/client.js'
import { legacy } from '../src/common.js'

const request = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params })
const response = (id, result) => ({ jsonrpc: '2.0', id, result })
const tool = (name, readOnlyHint) => ({
  name,
  annotations: { readOnlyHint },
  inputSchema: { type: 'object' },
})
function pair(options = {}, approve = async () => false) {
  const client = [],
    server = []
  const route = new Bridge({
    policy: policy(options),
    down: (m) => client.push(m),
    up: (m) => server.push(m),
    approve,
  })
  return { route, client, server }
}
test('framing accepts byte splits and CRLF and rejects invalid UTF-8, batches and partial frames', async () => {
  const message = request('α', 'tools/list'),
    buf = Buffer.from(JSON.stringify(message) + '\r\n')
  const read = async (a, n) => {
    const seen = []
    for await (const m of frames(Readable.from(a), n)) seen.push(m)
    return seen
  }
  assert.deepEqual(await read([...buf].map((x) => Buffer.from([x]))), [message])
  for (const bad of [Buffer.from([0xff, 10]), Buffer.from('[]\n'), buf.subarray(0, -2)])
    await assert.rejects(read([bad]))
  await assert.rejects(read([buf], 16))
})
test('filter retains pagination even for empty pages and hard-denies hidden names', async () => {
  const { route, client, server } = pair({ 'read-only': true })
  await route.fromClient(request(1, 'tools/list'))
  await route.fromServer(response(1, { tools: [tool('write_file', false)], nextCursor: 'p' }))
  assert.deepEqual(client.pop().result, { tools: [], nextCursor: 'p' })
  await route.fromClient(request(2, 'tools/list', { cursor: 'p' }))
  await route.fromServer(response(2, { tools: [tool('read_file', true)] }))
  await route.fromClient(request(3, 'tools/call', { name: 'write_file' }))
  assert.equal(client.pop().error.data.rule, 'read-only')
  assert.equal(server.length, 2)
  await route.fromClient(request(4, 'tools/call', { name: 'read_file' }))
  assert.equal(server.pop().id, 4)
})
test('IDs, errors and notification semantics survive out of order results', async () => {
  const { route, client, server } = pair()
  for (const id of [3, '3']) await route.fromClient(request(id, 'ping'))
  const err = { jsonrpc: '2.0', id: '3', error: { code: -32601, message: 'Not available' } }
  await route.fromServer(err)
  await route.fromServer(response(3, {}))
  assert.deepEqual(client, [err, response(3, {})])
  const req = request(1, 'roots/list')
  await route.fromServer(req)
  await route.fromClient(response(1, { roots: [] }))
  assert.equal(server.pop().id, 1)
  await route.fromClient(request(5, 'ping'))
  const cancel = { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 5 } }
  await route.fromClient(cancel)
  assert.deepEqual(server.pop(), cancel)
  await route.fromServer(response(5, {}))
  assert.equal(client.at(-1).method, 'roots/list')
})
test('a list change invalidates read hints and in-flight stale pages', async () => {
  const { route, client } = pair({ 'read-only': true })
  await route.fromClient(request(1, 'tools/list'))
  await route.fromServer({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' })
  await route.fromServer(response(1, { tools: [tool('read', true)] }))
  assert.equal(client.at(-1).error.data.rule, 'catalog-changed')
  await route.fromClient(request(2, 'tools/call', { name: 'read' }))
  assert.equal(client.at(-1).error.data.rule, 'read-only')
})
test('single-use approval never overrides path or list restrictions', async () => {
  let asks = 0
  const { route, client, server } = pair({ 'approve-writes': true }, async () => ++asks === 1)
  await route.fromClient(request(1, 'tools/call', { name: 'write', arguments: { path: '.env' } }))
  await route.fromClient(request(2, 'tools/call', { name: 'write' }))
  await route.fromClient(request(3, 'tools/call', { name: 'write' }))
  assert.equal(asks, 2)
  assert.deepEqual(
    server.map((m) => m.id),
    [2],
  )
  assert.deepEqual(
    client.map((m) => m.error.data.rule),
    ['sensitive-path', 'mutation'],
  )
})
test('legacy fallback handles pre-initialize errors without downgrading modern version errors', async () => {
  for (const code of [-32601, -32602, -32022]) {
    const requests = []
    const c = Object.assign(Object.create(Client.prototype), {
      n: 0,
      request: async (method) => {
        requests.push(method)
        return method === 'server/discover'
          ? { error: { code } }
          : {
              result: {
                protocolVersion: legacy,
                capabilities: { tools: {} },
                serverInfo: { name: 'local' },
              },
            }
      },
      server: { send: async (m) => requests.push(m.method) },
    })
    if (code === -32022) {
      await assert.rejects(c.start())
      assert.equal(requests.length, 1)
    } else {
      assert.equal(await c.start(), legacy)
      assert.deepEqual(requests, ['server/discover', 'initialize', 'notifications/initialized'])
    }
  }
})
test('looping pagination fails before producing a misleading partial report', async () => {
  const c = Object.assign(Object.create(Client.prototype), {
    request: async () => ({ result: { tools: [], nextCursor: 'cursor' } }),
  })
  await assert.rejects(c.list(), /pagination/)
})
