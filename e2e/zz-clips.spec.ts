import { mkdirSync, writeFileSync } from 'node:fs'
import { test } from '@playwright/test'
import { FORCE_FIELD_LOOP_MS, frameByFrame } from './layout.ts'

const look = process.env.FIELD ?? 'line'

test('clip', async ({ page, isMobile }) => {
  test.setTimeout(900_000)
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.stack))
  const dir = `clips/${isMobile ? 'phone' : 'computer'}-${look}`
  mkdirSync(dir, { recursive: true })
  const url = `/?preview=force-field&ui=v2&field=${look}`
  await frameByFrame(page, url, FORCE_FIELD_LOOP_MS, async (i) => {
    const shot = await page.screenshot({ type: 'jpeg', quality: 92 })
    writeFileSync(`${dir}/${String(i).padStart(4, '0')}.jpg`, shot)
  })
})
