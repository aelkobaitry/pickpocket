import { expect, test } from '@playwright/test'
import { newContextLike, resetRoom, rigGame, screenshot } from './support.ts'
test('gap between two clicks on one card', async ({ page, browser, baseURL, request }, info) => {
  test.setTimeout(300_000)
  test.skip(!!info.project.use.hasTouch)
  await resetRoom(request)
  const players = [page]
  for (let i = 1; i < 3; i++) players.push(await (await newContextLike(browser, page, info, baseURL!)).newPage())
  for (const [i, p] of players.entries()) {
    await p.goto('/?ui=v2')
    const box = p.getByRole('textbox', { name: 'Your nickname' })
    await box.fill(`P${i}`)
    await box.press('Enter')
    await expect(p.getByText(`You’re seated as P${i}.`)).toBeVisible()
  }
  await expect(page.getByRole('heading', { name: '3 of 6 are here' })).toBeVisible()
  await page.getByRole('button', { name: 'Start the game' }).click()
  let turn = -1
  for (const [i, p] of players.entries()) {
    await expect(p.getByRole('group', { name: 'Your hand' })).toBeVisible()
    if ((await p.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
  }
  const mover = players[turn]
  const s = (n: number) => Array.from({ length: n }, () => 'shield')
  await rigGame(request, { deal: [{ nickname: `P${turn}`, effects: [...s(3), 'take-random', ...s(4)] }] })
  const burgle = mover.locator('.player-hand button.card[data-kind="burgle"]')
  await expect(burgle).toHaveCount(1)
  await mover.waitForTimeout(2000)
  await mover.evaluate(() => {
    const w = window as unknown as { hits: number[] }
    w.hits = []
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest('.player-hand [data-card-id]')) w.hits.push(e.timeStamp)
    }, true)
  })
  for (const shot of [true, false]) {
    for (let n = 0; n < 25; n++) {
      await burgle.click()
      await expect(mover.locator('.status-title')).toHaveText('Burgle who?')
      await expect(mover.locator('.seat[data-aim="yes"]')).toHaveCount(2)
      if (shot) await screenshot(mover, info, 'zz')
      await mover.getByRole('button', { name: 'Cancel' }).click()
      await expect(mover.locator('.seat-target')).toHaveCount(0)
      await burgle.click()
      await mover.waitForTimeout(400)
      const open = (await mover.locator('.seat-target').count()) > 0
      const gap = await mover.evaluate(() => {
        const h = (window as unknown as { hits: number[] }).hits
        return Math.round(h[h.length - 1] - h[h.length - 2])
      })
      console.log(`GAP shot=${shot} ${gap}ms ${open ? 'opened' : 'IGNORED'}`)
      if (open) await mover.getByRole('button', { name: 'Cancel' }).click()
      await mover.waitForTimeout(400)
    }
  }
})
