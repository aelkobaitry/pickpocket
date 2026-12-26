import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import * as pw from '@playwright/test'
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
let hits = 0
createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname.replace(/^\/previews/, '')
  let f = join('dist-previews', p)
  if (!existsSync(f) || statSync(f).isDirectory()) f = 'dist-previews/index.html'
  if (f.endsWith('.webp')) hits++
  r.setHeader('content-type', T[extname(f)] ?? 'application/octet-stream')
  r.setHeader('cache-control', f.includes('assets') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate')
  r.end(readFileSync(f))
}).listen(4400)
const browser = await pw.chromium.launch()
const NETS = { '4G (9 Mbit/s, 100 ms)': [9e6, 100], 'slow 3G-like (1.6 Mbit/s, 300 ms)': [1.6e6, 300] }
for (const [size, view] of Object.entries({ phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 800 } } })) {
  for (const [net, [bits, latency]] of Object.entries(NETS)) {
    const ctx = await browser.newContext(view)
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: bits / 8, uploadThroughput: bits / 8 })
    await page.addInitScript(() => {
      window.marks = {}
      const t0 = performance.now()
      const tick = () => {
        const cards = [...document.querySelectorAll('.hand > .card[data-art]')]
        const t = Math.round(performance.now() - t0)
        if (cards.length) {
          window.marks.table ??= t
          if (cards.some((c) => getComputedStyle(c).opacity !== '0' && getComputedStyle(c.querySelector('.card-art img')).opacity === '0')) window.marks.shownBare ??= t
          if (cards.every((c) => getComputedStyle(c).opacity === '1' && getComputedStyle(c.querySelector('.card-art img')).opacity === '1')) window.marks.handWhole ??= t
          if (document.querySelector('.card-back') && getComputedStyle(document.querySelector('.card-back')).opacity !== '0') window.marks.backs ??= t
        }
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    for (const [when, cache] of [['empty cache', false], ['refresh', true]]) {
      hits = 0
      if (cache) await page.reload({ waitUntil: 'load' })
      else await page.goto('http://localhost:4400/previews/4', { waitUntil: 'load' })
      await page.waitForFunction(() => window.marks.handWhole !== undefined, null, { timeout: 60000 })
      await page.waitForTimeout(9000)
      console.log('SLOW', size, '|', net, '|', when, JSON.stringify(await page.evaluate(() => window.marks)), 'picture requests', hits)
    }
    await ctx.close()
  }
}
await browser.close(); process.exit(0)
