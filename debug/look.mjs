import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import * as pw from '@playwright/test'

const engine = process.argv[2]
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname.replace(/^\/previews/, '')
  let f = join('dist-previews', p)
  if (!existsSync(f) || statSync(f).isDirectory()) f = 'dist-previews/index.html'
  r.setHeader('content-type', T[extname(f)] ?? 'application/octet-stream')
  r.end(readFileSync(f))
}).listen(4400)
mkdirSync('shots', { recursive: true })
const browser = await pw[engine].launch()
const views = [
  { name: 'phone', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  { name: 'desktop', viewport: { width: 1280, height: 800 }, deviceScaleFactor: engine === 'webkit' ? 2 : 1 },
]
for (const { name, ...opts } of views) {
  const ctx = await browser.newContext(opts)
  const page = await ctx.newPage()
  await page.goto('http://localhost:4400/previews/cards')
  await page.waitForFunction(() => [...document.images].length > 20 && [...document.images].every((i) => i.complete))
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `shots/${engine}-${name}-cards.png` })
  // Per-card: line breaks, baseline offsets and sizes, as fractions of the card, at each size and as a flying card.
  const out = await page.evaluate(async () => {
    const root = getComputedStyle(document.documentElement)
    const large = Number.parseFloat(root.getPropertyValue('--card-w-large'))
    const normal = Number.parseFloat(root.getPropertyValue('--card-w'))
    const read = (card) => {
      const box = card.getBoundingClientRect()
      const r = (n) => Math.round(n * 1000) / 1000
      const part = (sel) => {
        const el = card.querySelector(sel)
        const range = document.createRange()
        const node = el.firstChild
        const lines = []
        let y = null
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i); range.setEnd(node, i + 1)
          const b = range.getClientRects()[0]
          if (!b) continue
          if (y === null || Math.abs(b.top - y) > b.height * 0.5) { lines.push({ t: '', y: r((b.top - box.top) / box.width), x: r((b.left - box.left) / box.width) }); y = b.top }
          lines[lines.length - 1].t += node.data[i]
        }
        return { fs: r(Number.parseFloat(getComputedStyle(el).fontSize) / card.offsetWidth * 100), foot: r((el.getBoundingClientRect().bottom - box.top) / box.width), lines }
      }
      const a = card.querySelector('.card-art').getBoundingClientRect(), im = card.querySelector('.card-art img').getBoundingClientRect()
      return { w: r(box.width), art: [r(a.bottom - im.bottom), r(a.bottom)], name: part('.card-name'), text: part('.card-text'), rarity: r((card.querySelector('.card-rarity').getBoundingClientRect().top - box.top) / box.width) }
    }
    const res = {}
    const host = document.createElement('div')
    host.id = 'probe'
    host.style.cssText = 'position:fixed;inset:0;z-index:99;background:#223;display:flex;flex-wrap:wrap;gap:8px;overflow:hidden'
    document.body.append(host)
    for (const src of document.querySelectorAll('section[aria-label="Cards in your hand"] .card[data-art]')) {
      const kind = src.dataset.kind + (src.dataset.art === 'full' ? '-full' : '')
      const make = (w, size, scaleTo) => {
        const c = src.cloneNode(true)
        c.dataset.size = size
        c.style.setProperty('--w', w + 'px')
        const wrap = document.createElement('div')
        wrap.className = 'probe-one'
        if (scaleTo) { wrap.style.cssText = `width:${scaleTo}px;height:${scaleTo * 1.4}px`; c.style.transformOrigin = '0 0'; c.style.transform = `scale(${scaleTo / w})` }
        wrap.append(c)
        host.append(wrap)
        return c
      }
      host.replaceChildren()
      const mid = Math.min(large, innerWidth * 0.44, (innerHeight * 0.4) / 1.4)
      const cards = { hand: make(name0() === 'p' ? 64.5 : normal, 'normal'), fly: make(mid, 'normal'), flyLand: make(mid, 'normal', normal), pile: make(normal, 'normal'), small: make(normal / 1.6, 'small'), large: make(large, 'large') }
      res[kind] = Object.fromEntries(Object.entries(cards).map(([k, c]) => [k, read(c)]))
    }
    host.remove()
    function name0() { return innerWidth < 500 ? 'p' : 'd' }
    return res
  })
  writeFileSync(`shots/${engine}-${name}.json`, JSON.stringify(out, null, 1))
  // Side by side, for looking at.
  await page.evaluate(() => {
    const host = document.createElement('div')
    host.id = 'probe'
    host.style.cssText = 'position:fixed;inset:0;z-index:99;background:#223;display:grid;grid-template-columns:repeat(6,auto);gap:6px;align-content:start;justify-content:start;overflow:hidden'
    document.body.append(host)
    const s = getComputedStyle(document.documentElement)
    const large = Number.parseFloat(s.getPropertyValue('--card-w-large')), normal = Number.parseFloat(s.getPropertyValue('--card-w'))
    for (const kind of ['burgle', 'corpse-explosion', 'decoy-trap', 'raise-dead', 'no-retreat', 'giant-shield', 'looting-spree', 'city-tax']) {
      const src = document.querySelector(`section[aria-label="Cards in your hand"] .card[data-kind="${kind}"]`)
      if (!src) continue
      for (const [w, size, to] of [[normal, 'normal'], [large, 'normal', normal], [large, 'large', normal]]) {
        const c = src.cloneNode(true)
        c.dataset.size = size
        c.style.setProperty('--w', w + 'px')
        const wrap = document.createElement('div')
        if (to) { wrap.style.cssText = `width:${to}px;height:${to * 1.4}px`; c.style.transformOrigin = '0 0'; c.style.transform = `scale(${to / w})` }
        wrap.append(c)
        host.append(wrap)
      }
    }
  })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `shots/${engine}-${name}-probe.png` })
  // The real thing: the motion preview as it plays.
  await page.goto('http://localhost:4400/previews/motion')
  const at = Date.now()
  for (let i = 0; i < 14; i++) {
    await page.screenshot({ path: `shots/${engine}-${name}-m${String(i).padStart(2, '0')}-${Date.now() - at}.jpg`, type: 'jpeg', quality: 70, scale: 'css' })
    await page.waitForTimeout(100)
  }
  await ctx.close()
}
await browser.close()
process.exit(0)
