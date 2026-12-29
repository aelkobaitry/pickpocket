import { chromium, webkit } from '@playwright/test'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
const root = join(import.meta.dirname, '../dist-previews')
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }
createServer((q, s) => {
  let f = join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname.replace(/^\/previews/, '')))
  if (!existsSync(f) || !statSync(f).isFile()) f = join(root, 'index.html')
  s.setHeader('content-type', types[extname(f)] ?? 'application/octet-stream')
  s.end(readFileSync(f))
}).listen(4400)
mkdirSync('shots', { recursive: true })
const { shots } = await import('./list.mjs')
const engines = { chromium: await chromium.launch(), webkit: await webkit.launch() }
await Promise.all(
  shots.map(async ({ name, mode, w = 390, h = 844, engine = 'chromium', act }) => {
    const phone = w < 900
    const c = await engines[engine].newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 1.5 : 1, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' })
    const page = await c.newPage()
    try {
      await page.goto(`http://localhost:4400/previews/${mode}`)
      await page.waitForLoadState('networkidle')
      await page.addStyleTag({ content: '.preview-nav{display:none}' })
      await page.evaluate(() => document.fonts.ready)
      if (act) await act(page)
      await page.waitForTimeout(300)
      await page.screenshot({ path: `shots/${name}.jpg`, type: 'jpeg', quality: 75 })
    } catch (e) { console.log('failed', name, String(e).slice(0, 300)) }
    await c.close()
  }),
)
process.exit(0)
