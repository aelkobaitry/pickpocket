import { mkdirSync, writeFileSync } from 'node:fs'
import { test } from '@playwright/test'
import {
  DESKTOP_SIZES,
  FORCE_FIELD_LOOP_MS,
  FORCE_FIELD_TABLES,
  PHONE_SIZES,
  frameByFrame,
} from './layout.ts'

const look = process.env.LOOK ?? 'v1'
const ui = look === 'v2' ? '&ui=v2' : ''

test('shots', async ({ page, isMobile }) => {
  test.setTimeout(900_000)
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.stack))
  mkdirSync('clips', { recursive: true })
  const save = async (name: string) => {
    writeFileSync(`clips/${look}-${name}.jpg`, await page.screenshot({ type: 'jpeg', quality: 82 }))
  }
  for (const size of isMobile ? PHONE_SIZES : DESKTOP_SIZES) {
    await page.setViewportSize(size)
    const at = `${size.width}x${size.height}`
    for (const { mode, loopMs } of FORCE_FIELD_TABLES) {
      let n = 0
      await frameByFrame(page, `/?preview=${mode}${ui}`, loopMs, async () => {
        if ((await page.locator('.motion-field').count()) > 0 && ++n === 6)
          await save(`${at}-${mode}`)
      })
    }
    if (size.width === 360 || size.width === 1024) continue
    let n = 0
    await frameByFrame(page, `/?preview=force-field${ui}`, FORCE_FIELD_LOOP_MS, async () => {
      if ((await page.locator('.motion-field').count()) > 0)
        await save(`${at}-seq-${String(++n).padStart(2, '0')}`)
    })
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let n = 0
  await frameByFrame(page, `/?preview=force-field${ui}`, 5000, async () => {
    if ((await page.locator('.motion-field').count()) > 0)
      await save(`still-${isMobile ? 'phone' : 'computer'}-${String(++n).padStart(2, '0')}`)
  })
})
