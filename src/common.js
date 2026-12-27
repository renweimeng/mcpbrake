import fs from 'node:fs'
import { resolve, dirname } from 'node:path'
import { userInfo } from 'node:os'

export const VERSION = '0.1.0'
export const modern = '2026-07-28'
export const legacy = '2025-11-25'
export const versionKey = 'io.modelcontextprotocol/protocolVersion'
export const MiB = 1024 * 1024
export const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
export class SafeError extends Error {}
export const fail = (s) => {
  throw new SafeError(s)
}
export const bytes = (v) => Buffer.byteLength(typeof v === 'string' ? v : JSON.stringify(v))
export const idOK = (v) => (typeof v === 'string' && v.length <= 512) || Number.isSafeInteger(v)
export function parentsSafe(name) {
  let p = dirname(resolve(name))
  while (dirname(p) !== p) {
    if (fs.lstatSync(p).isSymbolicLink()) fail('Symlinked parent folders are unsupported.')
    p = dirname(p)
  }
}
export function readLocal(name, cap = 8 * MiB) {
  parentsSafe(name)
  const st = fs.lstatSync(name)
  if (!st.isFile() || st.isSymbolicLink() || st.size > cap)
    fail('Expected a regular file within the size limit.')
  const f = fs.openSync(name, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const s = fs.fstatSync(f)
    if (!s.isFile() || s.dev !== st.dev || s.ino !== st.ino || s.size > cap)
      fail('Input changed while opening.')
    const buf = Buffer.alloc(s.size)
    let at = 0
    while (at < buf.length) {
      const n = fs.readSync(f, buf, at, buf.length - at, null)
      if (!n) fail('Input changed during read.')
      at += n
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } finally {
    fs.closeSync(f)
  }
}
export function jsonLocal(p, cap) {
  try {
    return JSON.parse(readLocal(p, cap))
  } catch {
    fail('Cannot read JSON. Check size, encoding, symlinks and permissions.')
  }
}
let user = ''
try {
  user = userInfo().username.toLowerCase()
} catch {}
export function label(name, ordinal = 0) {
  if (
    typeof name !== 'string' ||
    !/^[a-zA-Z][a-zA-Z0-9_.-]{0,62}$/.test(name) ||
    (user.length > 2 && name.toLowerCase().includes(user)) ||
    /(?:sk-|ghp_|github_pat_|AKIA|AIza|xox[baprs]-|[a-z\d]{26})/i.test(name)
  )
    return ordinal ? 'tool-' + ordinal : 'private-tool'
  return name
}
export function positive(v, min, max) {
  const n = Number(v)
  if (!Number.isSafeInteger(n) || n < min || n > max)
    fail(`Expected an integer between ${min} and ${max}.`)
  return n
}
export function openLog(path) {
  if (!path) return Object.assign(() => {}, { close() {} })
  let fd
  try {
    parentsSafe(path)
    const f = fs.constants
    fd = fs.openSync(path, f.O_WRONLY | f.O_APPEND | f.O_CREAT | f.O_NOFOLLOW | f.O_NONBLOCK, 0o600)
    const st = fs.fstatSync(fd)
    if (
      !st.isFile() ||
      st.nlink !== 1 ||
      (st.mode & 0o077) !== 0 ||
      (process.getuid && process.getuid() !== st.uid)
    )
      throw Error()
    // An unrelated file must never be silently turned into a log.
    if (st.size > 0) {
      const r = fs.openSync(path, f.O_RDONLY | f.O_NOFOLLOW | f.O_NONBLOCK)
      try {
        const check = fs.fstatSync(r),
          buf = Buffer.alloc(128)
        if (
          check.ino !== st.ino ||
          check.dev !== st.dev ||
          !check.isFile() ||
          !fs.readSync(r, buf, 0, 128, 0) ||
          !buf.toString().startsWith('{"format":"mcpbrake/1",')
        )
          throw Error()
      } finally {
        fs.closeSync(r)
      }
    }
    fs.fchmodSync(fd, 0o600)
  } catch {
    if (fd !== undefined) fs.closeSync(fd)
    fail('Use a new private log file or an existing mcpbrake log with mode 0600.')
  }
  const write = (tool, action, rule, before = 0, after = 0) => {
    const entry = {
      format: 'mcpbrake/1',
      time: new Date().toISOString(),
      tool: label(tool),
      action,
      rule,
      before,
      after,
    }
    fs.writeSync(fd, JSON.stringify(entry) + '\n')
  }
  write.close = () => fs.closeSync(fd)
  return write
}
