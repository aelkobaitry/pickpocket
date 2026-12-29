import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'
import * as pw from '@playwright/test'
const engine = process.argv[2]
const T = { '.html': 'text/html', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff2': 'font/woff2' }
createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname
  let f = join('ideas/page', p === '/' ? 'index.html' : p)
  if (!existsSync(f)) f = join('clips', p)
  if (!existsSync(f) || statSync(f).isDirectory()) return r.writeHead(404).end()
  r.setHeader('content-type', T[extname(f)] ?? 'application/octet-stream')
  r.end(readFileSync(f))
}).listen(4400)
mkdirSync('shots', { recursive: true })
const browser = await pw[engine].launch()
await Promise.all([['phone', { ...pw.devices['iPhone 14'], viewport: { width: 390, height: 740 }, deviceScaleFactor: 1 }], ['small', { viewport: { width: 360, height: 640 } }], ['pc', { viewport: { width: 1280, height: 800 } }]].map(async ([name, o]) => {
  const { defaultBrowserType, ...options } = o
  const page = await (await browser.newContext(options)).newPage()
  page.on('pageerror', (e) => console.log('PAGE ERROR', name, e.message))
  page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', name, m.text()))
  await page.goto('http://localhost:4400/')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `shots/page-${engine}-${name}-top.jpg`, type: 'jpeg', quality: 80 })
  console.log('CHECK', engine, name, 'wide', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'articles', await page.locator('article').count())
  const art = page.locator('[data-id=win]')
  await art.scrollIntoViewIfNeeded()
  await art.locator('.films').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const state = () => art.evaluate((a) => [...a.querySelectorAll('video')].map((v) => `${v.closest('figure').dataset.v} hidden=${v.closest('figure').hidden && getComputedStyle(v.closest('figure')).display === 'none'} t=${v.currentTime.toFixed(1)} paused=${v.paused} err=${v.error?.message ?? ''}`).join(' ; '))
  await page.waitForTimeout(2500)
  console.log('CHECK', engine, name, 'after 2.5s', await state())
  await page.waitForTimeout(6000)
  console.log('CHECK', engine, name, 'after 8.5s', await state())
  await page.screenshot({ path: `shots/page-${engine}-${name}-win.jpg`, type: 'jpeg', quality: 80 })
  if (name !== 'pc') await art.locator('[data-to=now]').click()
  else await art.locator('.film').first().click()
  await page.waitForTimeout(800)
  console.log('CHECK', engine, name, 'after a press', await state())
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({ path: `shots/page-${engine}-${name}-full.jpg`, type: 'jpeg', quality: 60, fullPage: true, scale: 'css' })
}))
await browser.close()
process.exit(0)
