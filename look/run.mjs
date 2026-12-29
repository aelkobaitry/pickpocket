import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium, webkit } from '@playwright/test'

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const serve = (dir, port) => createServer((q, s) => {
  const f = join(dir, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/previews/, ''))
  const file = existsSync(f) && statSync(f).isFile() ? f : join(dir, 'index.html')
  s.setHeader('content-type', types[extname(file)] ?? 'application/octet-stream')
  s.end(readFileSync(file))
}).listen(port)
serve('dist-previews', 4400)
serve('base/dist-previews', 4401)
mkdirSync('clips', { recursive: true })
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const browser = await chromium.launch()

if (process.argv[2] === 'speed') {
  // Alternating, so a slow spell of the machine hits both the same.
  for (const mode of ['motion', 'stolen', 'over', 'lobby', '6', 'deal-6']) {
    const got = { base: [], all: [] }
    for (let round = 0; round < 3; round++)
      for (const [name, port] of [['base', 4401], ['all', 4400]]) {
        if (mode === 'deal-6' && name === 'base') continue
        const context = await browser.newContext({ ...phone, deviceScaleFactor: 1 })
        const page = await context.newPage()
        const cdp = await context.newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
        await page.goto(`http://localhost:${port}/previews/${mode}`)
        await page.waitForLoadState('networkidle')
        const ms = mode === 'motion' || mode === 'stolen' ? 14000 : 4000
        got[name].push(...(await page.evaluate((ms) => new Promise((done) => {
          const gaps = []
          let last = performance.now()
          const end = last + ms
          const tick = (now) => { gaps.push(now - last); last = now; now < end ? requestAnimationFrame(tick) : done(gaps) }
          requestAnimationFrame(tick)
        }), ms)))
        const { metrics } = await cdp.send('Performance.enable').then(() => cdp.send('Performance.getMetrics'))
        got[name].m ??= []
        got[name].m.push(metrics.find((m) => m.name === 'Nodes').value)
        await context.close()
      }
    for (const name of ['base', 'all']) {
      const g = [...got[name]].slice(1).sort((a, b) => a - b)
      if (!g.length) continue
      const at = (p) => g[Math.floor((g.length - 1) * p)].toFixed(1)
      console.log('CHECK speed', mode, name, `frames ${g.length} mean ${(g.reduce((a, b) => a + b, 0) / g.length).toFixed(1)} p50 ${at(0.5)} p95 ${at(0.95)} p99 ${at(0.99)} max ${at(1)} over34 ${g.filter((x) => x > 34).length} over50 ${g.filter((x) => x > 50).length} nodes ${got[name].m}`)
    }
  }
  await browser.close()
  process.exit(0)
}

async function step(page, ms) {
  await page.clock.runFor(ms)
  await page.evaluate(async (ms) => {
    const flush = async () => {
      for (let n = 0; n < 3; n++) await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(null) })
    }
    const seen = (window.held ??= new WeakSet())
    const hold = () => { for (const a of document.getAnimations()) if (!seen.has(a)) { seen.add(a); a.pause(); a.currentTime = 0 } }
    const known = document.getAnimations().filter((a) => seen.has(a))
    await flush(); hold()
    for (const a of known) {
      const at = Number(a.currentTime) + ms
      if (at >= Number(a.effect?.getComputedTiming().endTime)) a.finish()
      else a.currentTime = at
    }
    await flush(); hold()
  }, ms)
}

const button = (name) => (page) => page.getByRole('button', { name }).first()
const down = (of) => async (page) => { const b = await of(page).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down() }
const up = (page) => page.mouse.up()
const write = async (page) => { const f = page.locator('.chat textarea, .chat input').first(); await f.fill('anyone home?'); await f.press('Enter') }
// [name, mode, ms, every, { at: act }]
const films = [
  ['motion', 'motion', 14400, 150, {}],
  ['deal', 'deal-6', 3000, 100, {}],
  ['over', 'over', 3200, 100, {}],
  ['lobby', 'lobby', 1200, 50, { 200: down(button('Copy link')), 300: up }],
  ['chat', 'chat', 1700, 50, { 200: down((p) => p.locator('.chat button').first()), 280: up, 850: write, 1000: write, 1050: write, 1100: write }],
]
for (const [name, mode, ms, every, acts] of films) {
  const context = await browser.newContext(phone)
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('PAGE ERROR', name, e.stack))
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(3_600_000)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Animation.enable')
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
  await page.goto(`http://localhost:4400/previews/${mode}`)
  await page.evaluate(() => document.fonts.ready)
  rmSync('shots', { recursive: true, force: true })
  mkdirSync('shots')
  let n = 0
  try {
    for (let t = 0; t <= ms; t += every / 2) {
      for (const at of Object.keys(acts)) if (Number(at) === t || (Number(at) > t && Number(at) < t + every / 2)) await acts[at](page)
      await step(page, every / 2)
      if (t % every) continue
      await page.screenshot({ path: `shots/${String(n++).padStart(3, '0')}.png`, scale: 'css' })
    }
  } catch (e) { console.log('PAGE ERROR', name, e.message) }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'shots/%03d.png', '-vf', 'scale=234:-1,tile=8x3:padding=4', '-q:v', '4', `clips/${name}-%02d.jpg`])
  await context.close()
}
await browser.close()
const safari = await webkit.launch()
for (const mode of ['over', '5', 'lobby', 'chat']) {
  const page = await (await safari.newContext(phone)).newPage()
  await page.goto(`http://localhost:4400/previews/${mode}`)
  await page.waitForTimeout(3500)
  await page.screenshot({ path: `clips/webkit-${mode}.png`, scale: 'css' })
}
await safari.close()
process.exit(0)
