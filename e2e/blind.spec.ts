import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, handOrder, newContextLike, resetRoom, rigGame, screenshot } from './support.ts'

// A Burgle picks two face-down cards from the target's hand, at places in the order it is arranged.
let unexpected: string[] = []

const SOON = { timeout: 30_000 }
const LATER = { timeout: 60_000 }
// Nobody answers the window, so it stays short; the pick outlasts the 5 s heartbeat that tells a
// browser without Realtime that it has places to pick.
const WINDOW_MS = 2_000
const CHOICE_MS = 30_000

test.beforeEach(async ({ page, request }) => {
  unexpected = []
  guard(page, unexpected)
  await resetRoom(request)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

async function join(page: Page, nickname: string): Promise<void> {
  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  await box.fill(nickname)
  await box.press('Enter')
}

const hand = (player: Page) => player.locator('.player-hand button.card')

test('a Burgle picks two face-down places and gets exactly those cards', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(180_000)
  const touch = !!testInfo.project.use.hasTouch
  const names = ['Host', 'Second', 'Third'].map((name) =>
    `${name} ${testInfo.project.name}`.slice(0, 16),
  )
  const contexts: BrowserContext[] = []
  async function another(): Promise<Page> {
    const context = await newContextLike(browser, page, testInfo, baseURL!)
    contexts.push(context)
    const other = await context.newPage()
    guard(other, unexpected)
    return other
  }

  try {
    const players = [page, await another(), await another()]
    for (const [i, player] of players.entries()) {
      await join(player, names[i])
      await expect(player.getByText(`You’re seated as ${names[i]}.`)).toBeVisible()
    }
    const start = page.getByRole('button', { name: 'Start the game' })
    await expect(start).toBeEnabled(SOON)
    await start.click()

    let turn = -1
    for (const [i, player] of players.entries()) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      if ((await player.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
    }
    expect(turn).toBeGreaterThanOrEqual(0)
    const [mover, target, third] = [0, 1, 2].map((k) => players[(turn + k) % 3])
    const [moverName, targetName] = [0, 1].map((k) => names[(turn + k) % 3])

    await rigGame(request, {
      give: [{ nickname: moverName, effect: 'take-random' }],
      windowMs: WINDOW_MS,
      choiceMs: CHOICE_MS,
    })
    const burgle = mover.locator('.player-hand button.card[data-effect="take-random"]').first()
    await expect(burgle).toBeVisible(SOON)
    await expect(hand(target)).toHaveCount(7)
    if (touch) {
      await burgle.tap()
      await expect(burgle).toHaveAttribute('aria-pressed', 'true')
      await burgle.tap()
    } else {
      await burgle.click()
    }
    const picker = mover.getByRole('group', { name: /: pick a player\.$/ })
    await picker.locator('button[data-target-id]', { hasText: targetName }).click()

    const pick = mover.getByRole('region', { name: `Pick 2 cards from ${targetName}’s hand.` })
    await expect(pick).toBeVisible(LATER)
    const backs = pick
      .getByRole('group', { name: `${targetName}’s face-down cards` })
      .getByRole('button')
    await expect(backs).toHaveCount(7)
    // The backs carry no card id or kind, so nobody can tell which card sits where.
    await expect(pick.locator('[data-card-id], [data-kind]')).toHaveCount(0)
    await expect(target.locator('.choice-panel')).toContainText(
      `${moverName} is picking from your hand…`,
      SOON,
    )
    await expect(third.locator('.choice-panel')).toContainText(
      `${moverName} is picking from ${targetName}’s hand…`,
      SOON,
    )
    const order = await handOrder(target)
    expect(order).toHaveLength(7)

    await backs.nth(4).click()
    await backs.nth(1).click()
    await expect(backs.nth(4)).toHaveAttribute('aria-pressed', 'true')
    await expect(pick).toContainText('2 of 2 picked')
    await screenshot(mover, testInfo, 'table-blind-pick')
    await pick.getByRole('button', { name: 'Confirm' }).click()

    await expect(mover.getByRole('log')).toContainText(
      `You took 2 cards from ${targetName}: `,
      SOON,
    )
    await expect(target.getByRole('log')).toContainText(`${moverName} took 2 cards from you.`, SOON)
    for (const id of [order[1], order[4]]) {
      await expect(mover.locator(`.player-hand [data-card-id="${id}"]`)).toHaveCount(1, SOON)
      await expect(target.locator(`.player-hand [data-card-id="${id}"]`)).toHaveCount(0, SOON)
    }
    // The target keeps the rest in their order, then draws at the start of their turn.
    await expect(target.locator('.your-seat')).toHaveAttribute('data-turn', /.*/, SOON)
    const kept = order.filter((_, i) => i !== 1 && i !== 4)
    expect((await handOrder(target)).slice(0, kept.length)).toEqual(kept)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
