#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { VERSION, fail, positive, SafeError } from '../src/common.js'
import { policy } from '../src/policy.js'

const help = `mcpbrake · measure MCP tool definitions and guard a local stdio server
  mcpbrake audit [--config FILE]... [--manifest FILE]... [--json | --html [out.html]] [--redact]
  mcpbrake audit --audit-log FILE --html  # attach local event counts
  mcpbrake audit --probe [--protocol auto|modern|legacy] -- <trusted command> [args]
  mcpbrake wrap [--audit-log FILE] [--max-output BYTES] [--approve-writes] -- <trusted command> [args]
  Both modes accept --only a,b --drop c --read-only --policy policy.json
  Policy JSON keys: only and drop (arrays), readOnly (boolean), maxOutputBytes (integer).
  Child processes receive a minimal environment. Repeat --pass-env NAME as needed.
  --timeout MILLISECONDS controls probe or wrapper request deadlines.
Default audit reads configs only. Probe and wrap execute the command after --.
The proxy inspects MCP frames. It does not sandbox a process or its network access.`
const str = { type: 'string' },
  many = { type: 'string', multiple: true },
  bool = { type: 'boolean' }
async function main() {
  const args = process.argv.slice(2)
  if (!args.length || ['--help', '-h', 'help'].includes(args[0])) return console.log(help)
  if (['--version', '-v'].includes(args[0])) return console.log(VERSION)
  const mode = args.shift()
  if (!['audit', 'wrap'].includes(mode)) fail('Choose audit or wrap. See --help.')
  const cut = args.indexOf('--')
  const command = cut < 0 ? [] : args.splice(cut).slice(1)
  const html = args.indexOf('--html')
  if (mode === 'audit' && html >= 0 && (!args[html + 1] || args[html + 1].startsWith('-')))
    args[html] = '--html=mcpbrake.html'
  const options = {
    drop: many,
    only: many,
    policy: str,
    'read-only': bool,
    timeout: str,
    'pass-env': many,
    help: { ...bool, short: 'h' },
    ...(mode === 'audit'
      ? {
          html: str,
          'audit-log': str,
          config: many,
          manifest: many,
          json: bool,
          redact: bool,
          probe: bool,
          protocol: str,
        }
      : { 'audit-log': str, 'max-output': str, 'approve-writes': bool }),
  }
  const { values: v } = parseArgs({ args, options })
  if (v.help) return console.log(help)
  const execute = mode === 'wrap' || v.probe === true
  if (execute && !command.length)
    fail('Missing trusted command. Put -- immediately before the executable.')
  if (!execute && (cut >= 0 || v.protocol || v['pass-env'] || v.timeout))
    fail('Explicit --probe is required before a trusted command.')
  if ((v.manifest?.length || 0) > 16 || (v.config?.length || 0) > 64) fail('Too many explicit inputs.')
  if (v.html !== undefined && (!v.html || v.json)) fail('Choose --html [file.html] or --json.')
  const p = policy(v)
  if (mode === 'wrap') {
    const { wrap } = await import('../src/bridge.js')
    await wrap(command, p, {
      file: v['audit-log'],
      pass: v['pass-env'] || [],
      timeout: positive(v.timeout ?? 120000, 250, 3600000),
    })
    return
  }
  const { audit, aggregate, terminal } = await import('../src/audit.js')
  const report = await audit(v, command, p)
  if (v.html) {
    const { save } = await import('../src/view/index.js')
    save(v.html, report, v.redact)
    console.log(
      v.redact ? 'Share-only report saved.' : 'Private audit saved. Export the share card for sharing.',
    )
    console.log(
      v.html === 'mcpbrake.html'
        ? 'Open mcpbrake.html in your browser.'
        : 'Open the requested HTML file in your browser.',
    )
  } else
    console.log(
      v.json ? JSON.stringify(v.redact ? aggregate(report) : report) : terminal(report, v.redact),
    )
  if (
    report.configs.counts.unreadable ||
    (!report.summary.sources && !report.configs.counts.entries && !report.runtime?.total) ||
    report.runtime?.invalid
  )
    process.exitCode = 2
}
process.stdout.on('error', (e) => {
  process.exitCode = e.code === 'EPIPE' ? 0 : 1
})
main().catch((e) => {
  const message =
    e instanceof SafeError
      ? e.message
      : e?.code?.startsWith('ERR_PARSE_ARGS')
        ? 'Invalid options or missing -- separator. See --help.'
        : 'Operation failed. Check files, command and protocol.'
  console.error('mcpbrake: ' + message)
  process.exitCode = 1
})
