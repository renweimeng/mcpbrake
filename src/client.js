import { frames, launch, rpcError } from './wire.js'
import { modern, legacy, versionKey, VERSION, SafeError, fail, bytes, MiB, obj } from './common.js'

const clientInfo = { name: 'mcpbrake', version: VERSION }
export function paramsFor(protocol, params = {}) {
  if (protocol !== modern) return params
  return {
    ...params,
    _meta: {
      ...params._meta,
      [versionKey]: modern,
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/clientInfo': clientInfo,
    },
  }
}
export class Client {
  constructor(command, { pass = [], timeout = 6000, env = {} } = {}) {
    this.server = launch(command, pass, env)
    this.timeout = timeout
    this.n = 0
    this.waiting = new Map()
    this.problem = null
    this.reading = Promise.race([this.read(), this.server.broken]).catch((e) => {
      this.problem = e instanceof SafeError ? e : new SafeError('Server stream failed.')
      for (const slot of this.waiting.values()) slot.reject(this.problem)
      this.waiting.clear()
    })
  }
  async read() {
    for await (const m of frames(this.server.child.stdout)) {
      if ('method' in m) {
        if ('id' in m)
          await this.server.send(
            m.method === 'ping'
              ? { jsonrpc: '2.0', id: m.id, result: {} }
              : rpcError(m.id, -32601, 'Client capability unavailable'),
          )
        continue
      }
      const slot = this.waiting.get(m.id)
      if (slot) {
        this.waiting.delete(m.id)
        slot.resolve(m)
      }
    }
    fail('Server closed its output before the response.')
  }
  async request(method, params = {}, id = ++this.n, timeout = this.timeout) {
    if (this.problem) throw this.problem
    if (this.waiting.has(id)) fail('Duplicate client request ID.')
    let timer
    const answer = new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      timer = setTimeout(
        () => reject(Object.assign(new SafeError('Server response timed out.'), { timedOut: true })),
        timeout,
      )
    })
    try {
      const [, reply] = await Promise.all([
        this.server.send({ jsonrpc: '2.0', id, method, params: paramsFor(this.protocol, params) }),
        answer,
      ])
      return reply
    } finally {
      clearTimeout(timer)
      this.waiting.delete(id)
    }
  }
  async start(mode = 'auto') {
    if (mode !== 'legacy') {
      this.protocol = modern
      let probe
      try {
        probe = await this.request('server/discover', {}, ++this.n, this.timeout)
      } catch (e) {
        if (!e.timedOut || mode === 'modern') throw e
      }
      if (probe?.result) {
        const a = probe.result
        if (!a.supportedVersions?.includes(modern) || !obj(a.capabilities?.tools))
          fail('No common modern revision or tool support.')
        return modern
      }
      const code = probe?.error?.code
      if (code === -32022)
        fail('Modern protocol version unsupported. Only 2026-07-28 is implemented for this era.')
      if (code === -32020 || code === -32021 || mode === 'modern')
        fail('Discovery failed on the modern protocol.')
    }
    this.protocol = legacy
    const init = await this.request('initialize', {
      protocolVersion: legacy,
      capabilities: {},
      clientInfo,
    })
    const r = init.result
    if (
      !r ||
      ![legacy, '2025-06-18', '2025-03-26', '2024-11-05'].includes(r.protocolVersion) ||
      !obj(r.capabilities?.tools) ||
      !obj(r.serverInfo)
    )
      fail('Legacy initialization failed or tools are unavailable.')
    this.protocol = r.protocolVersion
    await this.server.send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    return this.protocol
  }
  async list() {
    const cursors = new Set(),
      tools = []
    let cursor,
      pages = 0,
      size = 0
    do {
      const reply = await this.request('tools/list', cursor === undefined ? {} : { cursor })
      if (!Array.isArray(reply.result?.tools)) fail('Server did not return a usable tools/list result.')
      const chunk = reply.result.tools
      size += bytes(chunk)
      if (++pages > 64 || tools.length + chunk.length > 2048 || size > 8 * MiB)
        fail('Tool list exceeds the audit limit.')
      tools.push(...chunk)
      cursor = reply.result.nextCursor
      if (cursor !== undefined) {
        if (typeof cursor !== 'string' || cursor.length > 4096 || cursors.has(cursor))
          fail('Invalid or looping tool pagination.')
        cursors.add(cursor)
      }
    } while (cursor !== undefined)
    return { tools, pages }
  }
  async close() {
    await this.server.stop()
    await this.reading
  }
}
export async function probe(command, opts) {
  const c = new Client(command, opts)
  let stop
  const interrupt = () => {
    c.server.signal('SIGTERM')
  }
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  try {
    const deadline = new Promise((_, reject) => {
      stop = setTimeout(
        () => reject(new SafeError('Probe exceeded its total time limit.')),
        Math.max(12000, opts.timeout * 3),
      )
    })
    return await Promise.race([
      (async () => {
        const protocol = await c.start(opts.mode)
        return { protocol, ...(await c.list()) }
      })(),
      deadline,
    ])
  } finally {
    clearTimeout(stop)
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
    await c.close()
  }
}
