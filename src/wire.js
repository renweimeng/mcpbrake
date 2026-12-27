import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { obj, fail, idOK, MiB, SafeError } from './common.js'

export const MAX_FRAME = 8 * MiB
export const policyError = (id, rule) => ({
  jsonrpc: '2.0',
  id,
  error: { code: -41001, message: 'mcpbrake blocked the message', data: { rule } },
})
export const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
export function shape(msg) {
  if (!obj(msg) || msg.jsonrpc !== '2.0' || ('id' in msg && !idOK(msg.id))) return false
  if ('method' in msg) {
    if (
      typeof msg.method !== 'string' ||
      !msg.method ||
      msg.method.length > 512 ||
      'result' in msg ||
      'error' in msg ||
      ('params' in msg && !obj(msg.params))
    )
      return false
    return 'id' in msg ? 'request' : 'notification'
  }
  if (!('id' in msg) || 'result' in msg === 'error' in msg) return false
  return obj(msg.result) ||
    (obj(msg.error) && Number.isSafeInteger(msg.error.code) && typeof msg.error.message === 'string')
    ? 'response'
    : false
}
export async function* frames(stream, cap = MAX_FRAME) {
  let parts = [],
    n = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  for await (const chunk of stream) {
    let start = 0
    while (start < chunk.length) {
      const lf = chunk.indexOf(10, start),
        end = lf === -1 ? chunk.length : lf
      n += end - start
      if (n > cap) fail('Frame exceeds 8 MiB. Stream closed.')
      if (end > start) parts.push(chunk.subarray(start, end))
      start = end + 1
      if (lf === -1) break
      let msg
      try {
        msg = JSON.parse(decoder.decode(parts.length === 1 ? parts[0] : Buffer.concat(parts, n)))
      } catch {
        fail('Invalid UTF-8 or JSON line. Stream closed.')
      }
      n = 0
      parts = []
      if (!shape(msg)) fail('Invalid MCP envelope. Stream closed.')
      yield msg
    }
  }
  if (n) fail('Unterminated MCP frame. Stream closed.')
}
export function writer(stream) {
  let chain = Promise.resolve()
  return (msg) => {
    const line = JSON.stringify(msg) + '\n'
    if (Buffer.byteLength(line) > MAX_FRAME + 1) fail('Outgoing frame too large.')
    chain = chain.then(async () => {
      if (stream.destroyed || stream.writableEnded) fail('Stream is unavailable.')
      if (!stream.write(line)) await once(stream, 'drain')
    })
    return chain
  }
}
export function launch(command, pass = [], overrides = {}) {
  if (!command.length || !command[0]) fail('Use -- followed by a trusted local server command.')
  const env = {}
  for (const k of [
    'HOME',
    'USERPROFILE',
    'PATH',
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    ...pass,
  ]) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k)) fail('Use environment variable names with --pass-env.')
    if (process.env[k] !== undefined) env[k] = process.env[k]
  }
  Object.assign(env, overrides)
  const group = process.platform !== 'win32'
  const child = spawn(command[0], command.slice(1), {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
    shell: false,
    windowsHide: true,
    detached: group,
  })
  const closed = new Promise((resolve) =>
    child.once('close', (code, signal) => resolve({ code, signal })),
  )
  let failure
  const broken = new Promise((_, reject) => {
    failure = () => reject(new SafeError('Server unavailable. Check the command and its permissions.'))
  })
  broken.catch(() => {})
  child.once('error', failure)
  child.stdin.on('error', failure)
  // Even server startup logs may contain secrets. Do not relay them.
  child.stderr.resume()
  function signal(sig) {
    if (!child.pid) return
    try {
      if (group) process.kill(-child.pid, sig)
      else child.kill(sig)
    } catch {}
  }
  const stop = async () => {
    child.stdin.end()
    if (!(await Promise.race([closed, delay(450, null, { ref: false })]))) {
      signal('SIGTERM')
      if (!(await Promise.race([closed, delay(600, null, { ref: false })]))) signal('SIGKILL')
    }
    return closed
  }
  return { child, closed, broken, stop, send: writer(child.stdin), signal }
}
