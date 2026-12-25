import { chromium } from '@playwright/test'
const browser = await chromium.launch({ channel: 'chrome' })
for (const [name, width, height] of [['m', 390, 844], ['d', 1280, 900]]) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await page.goto('http://127.0.0.1:8123/index.html')
  await page.waitForFunction(() => [...document.querySelectorAll('video')].every((v) => v.currentTime > 1.6))
  console.log(name, await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth, getComputedStyle(document.querySelector('h1')).fontFamily, document.fonts.check('700 20px Almendra')].join(' ')))
  await page.screenshot({ path: `page/${name}.jpg`, fullPage: true, type: 'jpeg', quality: 70 })
  await page.click('#pick-hexes')
  await page.waitForFunction(() => document.getElementById('phone').currentTime < 1.2 && document.getElementById('phone').currentTime > 0.1)
  console.log(name, 'switched', await page.getAttribute('#pick-hexes', 'aria-pressed'))
}
await browser.close()
