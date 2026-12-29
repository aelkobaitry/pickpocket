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
mkdirSync('clips', { recursive: true })
const browser = await pw[engine].launch()
const context = await browser.newContext({ ...pw.devices['iPhone 14'], defaultBrowserType: undefined })
const page = await context.newPage()
await page.goto('http://localhost:4400/previews/your-turn')
await page.waitForTimeout(700)
console.log('CHECK', engine, await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.turn-aura')); return [s.opacity, s.backgroundImage, getComputedStyle(document.querySelector('.table-frame'), '::after').backgroundImage].join(' | ') }))
await page.screenshot({ path: `clips/check-${engine}-turn.png` })
await page.goto('http://localhost:4400/previews/chat')
await page.waitForTimeout(500)
await page.locator('.chat-button').tap()
await page.waitForTimeout(400)
console.log('CHECK', engine, 'open ring', await page.evaluate(() => [document.activeElement.className, document.activeElement.matches(':focus-visible'), getComputedStyle(document.activeElement).outline].join(' | ')))
await page.screenshot({ path: `clips/check-${engine}-open.png` })
await page.touchscreen.tap(195, 120)
await page.waitForTimeout(400)
console.log('CHECK', engine, 'closed ring', await page.evaluate(() => [document.activeElement.className, document.activeElement.matches(':focus-visible'), getComputedStyle(document.activeElement).outline].join(' | ')))
await page.setContent(`<style>body{margin:0;background:#000}div{width:390px;height:100px;margin-bottom:10px}</style>
<div style="background:radial-gradient(ellipse max(34rem, 60%) 48% at 50% 100%, rgb(158 92 255 / .9), transparent)"></div>
<div style="background:radial-gradient(ellipse 34rem 48% at 50% 100%, rgb(158 92 255 / .9), transparent)"></div>
<div style="background:radial-gradient(ellipse calc(10px + 60%) 48% at 50% 100%, rgb(158 92 255 / .9), transparent)"></div>`)
await page.screenshot({ path: `clips/check-${engine}-gradient.png` })
await browser.close()
process.exit(0)
