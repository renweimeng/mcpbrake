import fs from 'node:fs'
import { resolve } from 'node:path'
import { homedir } from 'node:os'
import { jsonLocal, positive, fail, obj, MiB } from './common.js'

const names = (xs, cli = false) => {
  if (xs === undefined) return null
  if (!Array.isArray(xs)) fail('Tool lists must be arrays of exact names.')
  const values = cli ? xs.flatMap((x) => x.split(',').map((y) => y.trim())) : xs
  if (
    (cli && !values.length) ||
    values.length > 2048 ||
    values.some((x) => typeof x !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(x))
  )
    fail('Use nonempty literal tool names. No globs or spaces.')
  return new Set(values)
}
export function policy(args = {}) {
  const file = args.policy ? jsonLocal(args.policy, 128 * 1024) : {}
  if (
    !obj(file) ||
    Object.keys(file).some((k) => !['only', 'drop', 'readOnly', 'maxOutputBytes'].includes(k)) ||
    ('readOnly' in file && typeof file.readOnly !== 'boolean')
  )
    fail('Unknown or invalid policy field. See --help.')
  const a = names(file.only),
    b = names(args.only, true)
  const only = a && b ? new Set([...a].filter((x) => b.has(x))) : a || b
  const drop = new Set([...(names(file.drop) || []), ...(names(args.drop, true) || [])])
  const readOnly = !!(args['read-only'] || file.readOnly)
  const limit = positive(file.maxOutputBytes ?? args['max-output'] ?? 16384, 512, 2 * MiB)
  const maxOutputBytes = Math.min(limit, positive(args['max-output'] ?? limit, 512, 2 * MiB))
  return { only, drop, readOnly, maxOutputBytes, approve: args['approve-writes'] === true }
}
const words = (s) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
const high = new Set(
  'write append upload post patch update remove delete destroy add drop execute exec run bash shell install change set insert create edit rename move copy overwrite modify commit publish push send transfer pay erase unlink truncate mutate deploy save apply reset replace invoke eval grant chmod chown kill revoke purge export submit administer merge'.split(
    ' ',
  ),
)
export function risky(name, info) {
  if (info?.annotations?.destructiveHint === true || info?.annotations?.readOnlyHint === false)
    return true
  return words(name).some((x) => high.has(x))
}
export function readonly(name, info) {
  // A server-provided hint is advisory. Conflicting names and destructive flags win.
  return info?.annotations?.readOnlyHint === true && !risky(name, info)
}
export function excluded(name, info, p) {
  if (p.drop.has(name)) return 'drop'
  if (p.only && !p.only.has(name)) return 'only'
  if (p.readOnly && !readonly(name, info)) return 'read-only'
  return null
}
export function metadata(t) {
  // Persist only the small amount of information needed to enforce a subsequent call.
  const s = t.outputSchema,
    prop = s?.properties?.content
  const mirror = !!(
    s?.type === 'object' &&
    prop?.type === 'string' &&
    Object.keys(s).every((k) =>
      [
        'type',
        '$schema',
        'properties',
        'required',
        'additionalProperties',
        'description',
        'title',
      ].includes(k),
    ) &&
    Object.keys(s.properties).length === 1 &&
    Object.keys(prop).every((k) => ['type', 'description', 'title'].includes(k))
  )
  return {
    annotations: {
      readOnlyHint: t.annotations?.readOnlyHint,
      destructiveHint: t.annotations?.destructiveHint,
    },
    mirror,
  }
}
const suspect =
  /(?:^|[\/\s"'=:(])(?:\.env(?:[._-][^\/\s"'?#]*)?|\.ssh|\.aws|\.gnupg|\.kube|\.azure|\.docker|\.netrc|\.pypirc|\.npmrc|\.git-credentials|\.config\/gcloud|\.git\/config|\.codex\/auth\.json|\.claude\/\.credentials\.json|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|etc\/(?:shadow|passwd)|proc\/(?:self|\d+)\/environ|credentials\.json)(?=$|[\/\s"'?#:)])/i
const normal = (v) =>
  v
    .normalize('NFKC')
    .replace(/[\\\u2215\u2044\u29f8]/g, '/')
    .replace(/[\p{Cf}\u034F\uFE00-\uFE0F]/gu, '')
function pathText(s) {
  let t = normal(s)
  for (let n = 0; n < 4 && /%[0-9a-f]{2}/i.test(t); n++) {
    try {
      t = normal(decodeURIComponent(t.replace(/%(?![a-f0-9]{2})/gi, '%25')))
    } catch {
      return '\0'
    }
  }
  return t.replace(/\/{2,}/g, '/')
}
export function pathReason(s, field = '') {
  const t = pathText(s)
  if (t.includes('\0') || /%[0-9a-f]{2}/i.test(t) || /(?:^|[\/\s"'=])\.\.(?:[\/\s"'?#]|$)/.test(t))
    return 'path-traversal'
  if (suspect.test(t) || /(?:^|\/)[^\/\s]{1,100}\.(?:pem|p12|key|kdbx|pfx)(?:$|[?#])/i.test(t))
    return 'sensitive-path'
  // Follow existing paths for inspection only. Resolve no network URLs.
  if (
    t.length <= 4096 &&
    /(?:file|path|directory|uri|source|destination|target|root)/i.test(field) &&
    !t.includes('\n')
  ) {
    const v = t.replace(/^file:(?:\/localhost)?/i, '')
    if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) {
      try {
        const real = fs.realpathSync.native(
          resolve(v.startsWith('~/') ? homedir() + '/' + v.slice(2) : v),
        )
        if (suspect.test(pathText(real))) return 'sensitive-link'
      } catch {
        /* missing files remain subject to the server's access rules */
      }
    }
  }
  return null
}
const patterns = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g,
  /(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|AKIA[A-Z0-9]{16}|AIza[\w-]{25,}|xox[baprs]-[\w-]{10,})/g,
  /\b(?:Bearer|Basic)[ \t]+[A-Za-z0-9._~+\/=-]{6,}/gi,
  /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g,
  /(?:^|[^\w])(?:[A-Za-z0-9]{1,30}[_-]){0,3}(?:api[_-]?key|token|password|passwd|secret|access[_-]?key(?:[_-]?id)?|authorization|cookie)["']?\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}]+)/gim,
  /(?:https?|ssh|postgres(?:ql)?|mysql):\/\/[^\/@\s:]{1,100}:[^\/@\s]+@/gi,
]
export function redact(s) {
  for (const pat of patterns) s = s.replace(pat, '[REDACTED]')
  return s
}
const credentialKey =
  /^(?:[a-z0-9]+[_-]){0,3}(?:api[_-]?key|token|password|passwd|secret|access[_-]?key|authorization|cookie|private[_-]?key)$/i
export function inspectValues(data, checkPath = false) {
  const stack = [[data, '', 0]]
  let budget = 50000
  while (stack.length) {
    const [v, key, depth] = stack.pop()
    if (--budget < 0 || depth > 48) return 'inspection-limit'
    if (typeof v === 'string') {
      if (checkPath) {
        const p = pathReason(v, key)
        if (p) return p
      }
      if ((credentialKey.test(key) && v.trim()) || redact(v) !== v) return 'credential'
    } else if (obj(v) || Array.isArray(v)) {
      for (const [k, x] of Object.entries(v)) {
        if (stack.length > budget) return 'inspection-limit'
        if (redact(k) !== k) return 'credential'
        if (checkPath && pathReason(k)) return 'sensitive-path'
        stack.push([x, Array.isArray(v) ? key : k, depth + 1])
      }
    }
  }
  return null
}
export function inspectCall(params, info, p) {
  const name = params?.name
  if (
    typeof name !== 'string' ||
    !name.length ||
    name.length > 256 ||
    /[\x00-\x1f]/.test(name) ||
    (params.arguments !== undefined && !obj(params.arguments))
  )
    return 'invalid-tool'
  return (
    excluded(name, info, p) || inspectValues(params, true) || (risky(name, info) ? 'mutation' : null)
  )
}
