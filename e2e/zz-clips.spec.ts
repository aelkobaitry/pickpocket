import { mkdirSync, writeFileSync } from 'node:fs'
import { test } from '@playwright/test'
import { FORCE_FIELD_LOOP_MS, frameByFrame } from './layout.ts'

for (const look of ['v1', 'v2']) {
  test(`clip ${look}`, async ({ page, isMobile }) => {
    test.setTimeout(900_000)
    const dir = `clips/${isMobile ? 'phone' : 'computer'}-${look}`
    mkdirSync(dir, { recursive: true })
    await frameByFrame(
      page,
      `/?preview=force-field${look === 'v2' ? '&ui=v2' : ''}`,
      FORCE_FIELD_LOOP_MS,
      async (i) => {
        const shot = await page.screenshot({ type: 'jpeg', quality: 92 })
        writeFileSync(`${dir}/${String(i).padStart(4, '0')}.jpg`, shot)
      },
    )
  })
}
