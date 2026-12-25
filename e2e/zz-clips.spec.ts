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
  const cdp = await page.context().newCDPSession(page)
  if (isMobile) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.setViewportSize({ width: 390, height: 844 })
    for (const mode of ['motion', 'force-field-6']) {
      await page.goto(`/?preview=${mode}${ui}`)
      const gaps = await page.evaluate(
        () =>
          new Promise<number[]>((done) => {
            const out: number[] = []
            let last = performance.now()
            const step = (now: number) => {
              out.push(now - last)
              last = now
              if (out.reduce((a, b) => a + b, 0) > 7600) done(out)
              else requestAnimationFrame(step)
            }
            requestAnimationFrame(step)
          }),
      )
      gaps.sort((a, b) => a - b)
      const q = (p: number) => gaps[Math.floor((gaps.length - 1) * p)].toFixed(1)
      console.log('GAPS', look, mode, gaps.length, q(0.5), q(0.9), q(0.99), q(1))
    }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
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
    if (size.width !== 390 && size.width !== 1280) continue
    let n = 0
    await frameByFrame(page, `/?preview=force-field${ui}`, FORCE_FIELD_LOOP_MS, async () => {
      if ((await page.locator('.motion-field').count()) > 0)
        await save(`${at}-seq-${String(++n).padStart(2, '0')}`)
    })
  }
})
