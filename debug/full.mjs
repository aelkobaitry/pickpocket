import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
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
const page = await (await browser.newContext({ viewport: { width: 760, height: 1000 }, deviceScaleFactor: 3 })).newPage()
await page.goto('http://localhost:4400/previews/cards')
await page.waitForFunction(() => [...document.querySelectorAll('.card-art img')].length > 20 && [...document.querySelectorAll('.card-art img')].every((i) => 'loaded' in i.dataset))
await page.evaluate(() => document.fonts.ready)
await page.evaluate(() => {
  const host = document.createElement('div'); host.id = 'probe'
  host.style.cssText = 'position:absolute;left:0;top:0;z-index:99;background:#12111c;display:flex;flex-direction:column;gap:8px;padding:8px;width:760px'
  document.body.prepend(host)
  const row = (list) => { const d = document.createElement('div'); d.style.cssText = 'display:flex;gap:8px;align-items:flex-start'; d.append(...list); host.append(d) }
  const kinds = ['giant-shield', 'adrenaline-rush', 'dual-wield']
  const one = (k, to, art = 'full') => {
    const c = document.querySelector(`section[aria-label="Large cards"] .card[data-kind="${k}"][data-art="${art}"]`).cloneNode(true)
    c.style.setProperty('--w', to + 'px'); return c
  }
  const bare = one('giant-shield', 92); const im = bare.querySelector('img'); delete im.dataset.loaded; im.dataset.failed = ''
  row(kinds.map((k) => one(k, 210)))
  row([...kinds.map((k) => one(k, 92)), one('burgle', 92, 'card'), bare, one('giant-shield', 92, 'card')])
  row([...kinds.map((k) => one(k, 62)), one('burgle', 62, 'card'), ...kinds.map((k) => one(k, 38))])
})
await page.waitForTimeout(300)
await page.locator('#probe').screenshot({ path: `shots/${engine}-new.jpg`, type: 'jpeg', quality: 88 })
await browser.close()
process.exit(0)
