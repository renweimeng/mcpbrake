// Transparent observation for interoperability tests only. No frame is manufactured.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
const [file, exe, ...args] = process.argv.slice(2)
const child = spawn(exe, args, { stdio: ['pipe', 'pipe', 'ignore'] })
const note = (x) => appendFileSync(file, x + '\n', { mode: 0o600 })
const watch = (stream, tag) => {
  const rl = createInterface({ input: stream })
  rl.on('line', (line) => {
    try {
      const m = JSON.parse(line)
      if (
        [
          'server/discover',
          'initialize',
          'tools/list',
          'notifications/tools/list_changed',
          'notifications/cancelled',
          'notifications/progress',
          'subscriptions/listen',
        ].includes(m.method)
      )
        note(tag + ' ' + m.method)
    } catch {
      note('invalid frame')
    }
  })
}
watch(process.stdin, 'in')
watch(child.stdout, 'out')
process.stdin.pipe(child.stdin)
child.stdout.pipe(process.stdout)
child.on('close', (code) => {
  process.exitCode = code ?? 1
  process.stdin.destroy()
})
