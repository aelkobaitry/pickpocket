import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { settled } from './layout.ts'
import {
  enter,
  handDragPoints,
  handOrder,
  mouseDrag,
  screenshot,
  test,
  touchDrag,
} from './support.ts'

// A player drags a card to a new place in their hand, off their turn, and the order is kept
// by the server: it is still there after a reload.
const SOON = { timeout: 30_000 }

async function join(page: Page, nickname: string): Promise<void> {
  await enter(page, nickname)
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
}

test('a card dragged to a new place in your hand stays there after a reload', async ({
  page,
  another,
}, testInfo) => {
  test.setTimeout(120_000)
  const touch = !!testInfo.project.use.hasTouch
  const names = ['Host', 'Second'].map((name) => `${name} ${testInfo.project.name}`.slice(0, 16))
  const other = await another()
  const players = [page, other]
  for (const [i, player] of players.entries()) await join(player, names[i])
  const start = page.getByRole('button', { name: 'Start the game' })
  await expect(start).toBeEnabled(SOON)
  await start.click()

  for (const player of players) {
    await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
  }
  // Arranging works at any time, so the player waiting for their turn does it.
  const onTurn = (await page.locator('.your-seat').getAttribute('data-turn')) !== null
  const mover = onTurn ? other : page
  const hand = mover.locator('.player-hand')
  await expect(hand.locator('button.card')).toHaveCount(7)
  await expect(mover.locator('.card-arriving')).toHaveCount(0)
  const before = await handOrder(mover)

  if (!touch) {
    // The hand fans out under the pointer, so measure once it has.
    await hand.locator('button.card').first().hover()
    await settled(mover)
  }
  const { start: grab, end } = await handDragPoints(mover, 0, [2, 3])
  const drag = touch ? touchDrag : mouseDrag
  const lift = await drag(mover, grab, end, { release: false })
  await expect(hand.locator('.hand')).toHaveAttribute('data-dragging', '')
  await expect(hand.locator('.card-dragging')).toHaveAttribute('data-card-id', before[0])
  await screenshot(mover, testInfo, 'arrange-dragging')
  await lift()

  const after = [before[1], before[2], before[0], ...before.slice(3)]
  await expect.poll(() => handOrder(mover)).toEqual(after)
  await expect(hand.locator('.hand')).not.toHaveAttribute('data-dragging')
  // The drop played nothing: still 7 cards and no card waiting for a target.
  await expect(hand.locator('button.card')).toHaveCount(7)
  await expect(mover.getByRole('group', { name: /: pick a player\.$/ })).toHaveCount(0)
  expect(await mover.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0])

  await mover.reload()
  await expect(mover.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
  await expect.poll(() => handOrder(mover), SOON).toEqual(after)
  await screenshot(mover, testInfo, 'arrange-after-reload')
})
