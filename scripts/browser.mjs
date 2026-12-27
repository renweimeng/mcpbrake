import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)('playwright')
const browser = await chromium.launch({ headless: true })
const capture = process.argv.includes('--capture'),
  errors = []
const open = async (width, file = 'docs/preview.html', scale = 1) => {
  const page = await browser.newPage({
    viewport: { width, height: 950 },
    offline: true,
    permissions: ['clipboard-read', 'clipboard-write'],
    deviceScaleFactor: scale,
  })
  page.setDefaultTimeout(4500)
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console error')
  })
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('network')
  })
  await page.goto(pathToFileURL(resolve(file)).href)
  await page.evaluate(() => document.fonts.ready)
  return page
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
try {
  console.log('Offline Chromium', browser.version())
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    const p = await open(width, 'docs/preview.html', width === 1440 ? 2 : 1)
    const read = (id) => p.locator('#' + id).textContent()
    const click = (id) => p.locator('#' + id).click()
    assert.equal(await overflow(p), 0)
    assert.equal(await p.locator('#rows input').count(), 27)
    assert.equal(await p.locator('#rows input:checked').count(), 13)
    assert.ok(await p.locator('.tool .bar').first().isVisible())
    assert.match(await read('counts'), /2,795/)
    assert.match(await read('delta'), /47.9%/)
    assert.match(await read('code'), /--read-only/)
    assert.match(await read('guard'), /8/)
    if (capture && width === 1440)
      await p.screenshot({ path: 'docs/preview-dashboard.png', fullPage: true })
    if (capture && width === 390) await p.screenshot({ path: 'docs/preview-mobile.png', fullPage: true })
    assert.match(await read('code'), /<your-server-command>$/)
    assert.equal(await p.locator('#review.summary').count(), 1)
    assert.match(await read('events'), /Possible secret|Tool can write/)
    await click('full')
    assert.equal(await p.locator('#rows input:checked').count(), 27)
    assert.match(await read('counts'), /5,365→5,365/)
    await click('readonly')
    await p.getByRole('checkbox', { name: /read_text_file/ }).uncheck()
    assert.doesNotMatch(await read('counts'), /2,795/)
    assert.match(await read('code'), /--only/)
    assert.doesNotMatch(await read('code'), /read_text_file/)
    assert.equal(await overflow(p), 0)
    await click('copy')
    await p.waitForFunction(() => document.querySelector('#copy-note').textContent.includes('Copied'))
    assert.match(await read('copy-note'), /Copied/)
    const prefix = await p.evaluate(() => navigator.clipboard.readText())
    assert.equal(prefix, (await read('code')).replace(/<your-server-command>$/, ''))
    await click('policy-tab')
    const policy = JSON.parse(await read('code'))
    assert.equal(policy.only.length, 9)
    await click('copy')
    await p.waitForFunction(() => document.querySelector('#copy-note').textContent.includes('Copied'))
    assert.match(await read('copy-note'), /Copied/)
    await p.locator('#catalog').selectOption('1')
    assert.equal(JSON.parse(await read('code')).readOnly, true)
    assert.equal(await p.locator('#rows input').count(), 9)
    assert.equal(await p.locator('#scope').inputValue(), '1')
    await p.locator('#scope').selectOption('0')
    assert.equal(await p.locator('#catalog').inputValue(), '0')
    assert.equal(await p.locator('#rows input').count(), 18)
    await p.locator('#scope').selectOption('all')
    await click('initial')
    await p.locator('#filter').selectOption('risk')
    assert.equal(await p.locator('#rows input').count(), 8)
    await p.locator('#filter').selectOption('flags')
    assert.equal(await p.locator('#rows input').count(), 0)
    await p.locator('#filter').selectOption('all')
    await p.locator('#action').selectOption('redact')
    assert.equal(await p.locator('#events .record').count(), 2)
    await click('share')
    assert.equal(await p.locator('#card').evaluate((e) => e.scrollWidth - e.clientWidth), 0)
    assert.equal(await overflow(p), 0)
    if (width === 1440) {
      for (const ext of ['svg', 'png']) {
        const [download] = await Promise.all([p.waitForEvent('download'), click(ext)])
        const data = readFileSync(await download.path())
        if (ext === 'svg') {
          assert.doesNotMatch(
            data.toString(),
            /read_file|edit_file|Memory|Filesystem|catalogId|protocolVersion|credential|<script|href=/i,
          )
          assert.match(data.toString(), /2,795/)
        } else {
          assert.equal(data.readUInt32BE(16), 2400)
          assert.equal(data.readUInt32BE(20), 1260)
          if (capture) writeFileSync('docs/preview-share-card.png', data)
        }
        console.log(ext, 'download', data.length, 'bytes')
      }
    }
    await click('close')
    console.log(
      width,
      'px · overflow',
      await overflow(p),
      '· selection, filters, command, policy and copy OK',
    )
    await p.close()
  }
  const safe = await open(320, 'docs/share.html')
  assert.equal(await safe.locator('#rows').count(), 0)
  assert.equal(await overflow(safe), 0)
  await safe.close()
  assert.deepEqual(errors, [])
  console.log('PASS share-only and dashboard. No external requests, script or console errors.')
} finally {
  await browser.close()
}
