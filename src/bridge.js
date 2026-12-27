import { ReadStream } from 'node:tty'
import fs from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { openLog, idOK, bytes, obj, fail, label, SafeError, versionKey } from './common.js'
import { launch, writer, frames, policyError, rpcError } from './wire.js'
import { inspectCall, inspectValues, excluded, metadata } from './policy.js'
import { protectResult } from './output.js'

// A TTY handle uses nonblocking terminal I/O. A regular fs ReadStream can
// keep a second worker read pending after the first line or after a timeout.
export async function askTTY(tool, signal) {
  let input, output, readline, timer, fd
  try {
    if (process.platform === 'win32' || signal?.aborted) return false
    fd = fs.openSync('/dev/tty', fs.constants.O_RDONLY | fs.constants.O_NOCTTY)
    input = new ReadStream(fd)
    fd = undefined
    output = fs.openSync('/dev/tty', fs.constants.O_WRONLY | fs.constants.O_NOCTTY)
    readline = createInterface({ input, terminal: false })
    const cancel = new AbortController()
    timer = setTimeout(() => cancel.abort(), 15000)
    const stop = signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal
    const prompt = 'mcpbrake • Allow one high-risk call to ' + label(tool) + '? Type allow once [deny] '
    fs.writeSync(output, prompt)
    return (await readline.question('', { signal: stop })).trim() === 'allow once'
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    readline?.close()
    input?.destroy()
    if (output !== undefined) fs.closeSync(output)
    if (fd !== undefined) fs.closeSync(fd)
  }
}

export class Bridge {
  constructor({ policy, up, down, log = () => {}, approve = askTTY, timeout = 120000 }) {
    this.policy = policy
    this.up = up
    this.down = down
    this.log = log
    this.approve = approve
    this.timeout = timeout
    this.pending = new Map()
    this.reverse = new Set()
    this.catalog = new Map()
    this.generation = 0
    this.approval = null
  }
  deny(id, tool, rule, before = 0) {
    this.log(tool, 'deny', rule, before, 0)
    return this.down(policyError(id, rule))
  }
  cancelApproval() {
    this.approval?.controller.abort()
  }
  async fromClient(m) {
    if (!('method' in m)) {
      if (!this.reverse.delete(m.id)) fail('Unexpected client response.')
      if (inspectValues(m, true)) return this.up(policyError(m.id, 'sensitive-response'))
      return this.up(m)
    }
    const { method, id, params = {} } = m
    const request = Object.hasOwn(m, 'id')
    if (!request) {
      if (method === 'notifications/cancelled' && idOK(params.requestId)) {
        if (this.approval?.id === params.requestId) {
          this.cancelApproval()
          return
        }
        this.pending.delete(params.requestId)
      }
      // Never execute requests disguised as notifications or reply to a notification.
      if (method === 'tools/call' || method === 'resources/read' || method === 'tools/list') return
      if (inspectValues(params)) return
      return this.up(m)
    }
    if (this.pending.has(id) || this.approval?.id === id) fail('Duplicate active request ID.')
    if (this.pending.size >= 512) return this.deny(id, 'request', 'inflight-limit')
    const name = method === 'tools/call' ? params.name : undefined
    const info = this.catalog.get(name)
    if (method === 'tools/call') {
      const reason = inspectCall(params, info, this.policy)
      if (reason === 'invalid-tool') return this.down(rpcError(id, -32602, 'Invalid tool parameters'))
      if (reason) {
        if (reason !== 'mutation' || !this.policy.approve || this.approval)
          return this.deny(id, name, reason, bytes(m))
        const controller = new AbortController()
        const generation = this.generation
        this.approval = { id, controller }
        let allowed = false
        try {
          allowed = await this.approve(name, controller.signal)
        } finally {
          this.approval = null
        }
        if (controller.signal.aborted) return
        if (!allowed || generation !== this.generation) return this.deny(id, name, reason, bytes(m))
        this.log(name, 'allow', 'approved-once', bytes(m), bytes(m))
      } else this.log(name, 'allow', 'call', bytes(m), bytes(m))
    } else if (method === 'resources/read' || method === 'resources/subscribe') {
      const rule = inspectValues(params, true)
      if (rule) return this.deny(id, 'resource', rule, bytes(m))
    } else if (inspectValues(params)) return this.deny(id, 'request', 'credential', bytes(m))
    if (method === 'initialize') this.resetCatalog()
    this.pending.set(id, {
      method,
      name,
      info,
      at: Date.now(),
      generation: this.generation,
      version: params._meta?.[versionKey],
    })
    return this.up(m)
  }
  resetCatalog() {
    this.catalog.clear()
    this.generation++
  }
  list(id, result, slot) {
    if (slot.generation !== this.generation) return this.deny(id, 'catalog', 'catalog-changed')
    if (
      !Array.isArray(result.tools) ||
      result.tools.length > 2048 ||
      (result.nextCursor !== undefined &&
        (typeof result.nextCursor !== 'string' || result.nextCursor.length > 4096))
    )
      return this.deny(id, 'catalog', 'invalid-list')
    const visible = [],
      staged = new Map()
    for (const t of result.tools) {
      if (
        !obj(t) ||
        typeof t.name !== 'string' ||
        !t.name ||
        t.name.length > 256 ||
        !obj(t.inputSchema) ||
        staged.has(t.name)
      )
        return this.deny(id, 'catalog', 'invalid-tool')
      const info = metadata(t)
      staged.set(t.name, info)
      if (!excluded(t.name, info, this.policy)) visible.push(t)
    }
    const next = { ...result, tools: visible }
    if (inspectValues(next)) return this.deny(id, 'catalog', 'sensitive-list')
    for (const [k, v] of staged) {
      if (this.catalog.size >= 2048 && !this.catalog.has(k))
        return this.deny(id, 'catalog', 'tool-limit')
      this.catalog.set(k, v)
    }
    // Preserve cursor even for an empty filtered page. The next page may match.
    if (visible.length !== result.tools.length)
      this.log('catalog', 'filter', 'tool-policy', bytes(result), bytes(next))
    return this.down({ jsonrpc: '2.0', id, result: next })
  }
  async fromServer(m) {
    if ('method' in m) {
      if (m.method === 'notifications/tools/list_changed') this.resetCatalog()
      if (inspectValues(m.params)) {
        if ('id' in m) return this.up(policyError(m.id, 'sensitive-message'))
        return
      }
      if ('id' in m) {
        if (this.reverse.size >= 128 || this.reverse.has(m.id))
          fail('Invalid reverse request count or ID.')
        this.reverse.add(m.id)
      }
      return this.down(m)
    }
    const slot = this.pending.get(m.id)
    if (!slot) return // orphaned or already cancelled
    this.pending.delete(m.id)
    const tool = slot.name || 'request'
    if (m.error) {
      if (inspectValues(m.error)) return this.deny(m.id, tool, 'sensitive-error', bytes(m.error))
      this.log(tool, 'error', 'upstream', bytes(m.error), bytes(m.error))
      return this.down(m)
    }
    if (slot.method === 'tools/list') return this.list(m.id, m.result, slot)
    if (slot.method === 'tools/call') {
      const result = protectResult(m.result, slot.info, this.policy.maxOutputBytes)
      if (result.deny) return this.deny(m.id, tool, result.deny, result.before)
      for (const a of result.actions) this.log(tool, a.action, a.rule, a.before, a.after)
      if (!result.actions.length) this.log(tool, 'allow', 'result', result.before, result.after)
      return this.down({ jsonrpc: '2.0', id: m.id, result: result.value })
    }
    if (inspectValues(m.result)) return this.deny(m.id, tool, 'sensitive-result', bytes(m.result))
    if (
      ['resources/read', 'prompts/get'].includes(slot.method) &&
      bytes(m.result) > this.policy.maxOutputBytes
    )
      return this.deny(m.id, tool, 'oversize-opaque', bytes(m.result))
    return this.down(m)
  }
  async expire(now = Date.now()) {
    for (const [id, w] of this.pending) {
      if (now - w.at < this.timeout || w.method === 'subscriptions/listen') continue
      this.pending.delete(id)
      await this.up({
        jsonrpc: '2.0',
        method: 'notifications/cancelled',
        params: { requestId: id, reason: 'Request timeout' },
      })
      await this.deny(id, w.name || 'request', 'request-timeout')
    }
  }
}

export async function wrap(command, p, { file, pass, timeout } = {}) {
  const log = openLog(file)
  let proc, interval, bridge, approvalTask
  const terminate = () => {
    proc?.signal('SIGTERM')
    process.stdin.destroy()
  }
  try {
    proc = launch(command, pass)
    bridge = new Bridge({ policy: p, timeout, log, up: proc.send, down: writer(process.stdout) })
    process.once('SIGINT', terminate)
    process.once('SIGTERM', terminate)
    const watchdog = new Promise((_, reject) => {
      let running = false
      interval = setInterval(
        async () => {
          if (running) return
          running = true
          try {
            await bridge.expire()
          } catch (e) {
            reject(e)
          } finally {
            running = false
          }
        },
        Math.min(1000, bridge.timeout),
      )
      interval.unref()
    })
    const client = (async () => {
      for await (const msg of frames(process.stdin)) {
        const prev = bridge.approval
        const work = bridge.fromClient(msg)
        // Continue serving unrelated messages and cancellation while the terminal is open.
        if (!prev && bridge.approval) {
          approvalTask = work
          work.catch(() => terminate())
        } else await work
      }
      bridge.cancelApproval()
      if (approvalTask) await approvalTask
      proc.child.stdin.end()
      const status = await Promise.race([
        proc.closed,
        new Promise((_, reject) => {
          const t = setTimeout(() => reject(new SafeError('Server did not exit after EOF.')), 2000)
          t.unref()
        }),
      ])
      if (status.code !== 0) fail('Server exited unexpectedly.')
    })()
    const server = (async () => {
      for await (const msg of frames(proc.child.stdout)) await bridge.fromServer(msg)
      const { code } = await proc.closed
      if (code !== 0 || bridge.pending.size) fail('Server closed with unfinished requests or failure.')
    })()
    await Promise.race([server, proc.broken, watchdog, client.then(() => server)])
  } finally {
    bridge?.cancelApproval()
    if (approvalTask) await approvalTask.catch(() => {})
    clearInterval(interval)
    process.off('SIGINT', terminate)
    process.off('SIGTERM', terminate)
    process.stdin.destroy()
    if (proc) await proc.stop()
    log.close()
  }
}
