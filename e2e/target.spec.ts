import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, runOut, screenshot } from './support.ts'

// Three players, one of whom picks another from the table itself and takes two of their cards; then
// two players, where there is nobody to pick between.
let unexpected: string[] = []

const SOON = { timeout: 15_000 }
// A click otherwise waits for the whole test's timeout, and then the report can't say which one.
const CLICK = { timeout: 15_000 }

test.beforeEach(({ page }) => {
  unexpected = []
  guard(page, unexpected)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

test('a card asks who it hits, and the players themselves are the answer', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
  await resetRoom(request)
  const touch = !!testInfo.project.use.hasTouch
  const names = ['Host', 'Second', 'Third'].map((name) =>
    `${name} ${testInfo.project.name}`.slice(0, 16),
  )
  const contexts: BrowserContext[] = []
  const players: Page[] = [page]
  try {
    for (let i = 1; i < 3; i++) {
      const context = await newContextLike(browser, page, testInfo, baseURL!)
      contexts.push(context)
      const other = await context.newPage()
      guard(other, unexpected)
      players.push(other)
    }
    for (const [i, player] of players.entries()) {
      await player.goto('/')
      const box = player.getByRole('textbox', { name: 'Your nickname' })
      await box.fill(names[i])
      await box.press('Enter')
      await expect(player.getByText(`You’re seated as ${names[i]}.`)).toBeVisible()
    }
    await expect(page.getByRole('heading', { name: '3 of 6 are here' })).toBeVisible(SOON)
    await screenshot(page, testInfo, 'target-lobby')

    await page.getByRole('button', { name: 'Start the game' }).click(CLICK)
    let turn = -1
    for (const [i, player] of players.entries()) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      if ((await player.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
    }
    expect(turn).toBeGreaterThanOrEqual(0)
    const [mover, victim] = [players[turn], players[(turn + 1) % 3]]
    const [moverName, victimName] = [names[turn], names[(turn + 1) % 3]]
    await expect(victim.locator('.status-title')).toHaveText(`${moverName}’s turn`, SOON)

    await expect(mover.locator('.status-title')).toHaveText('Your turn', SOON)
    // Mid-hand, right under the question it asks, so it rises towards the Cancel button.
    const shields = (n: number) => Array.from({ length: n }, () => 'shield')
    await rigGame(request, {
      deal: [{ nickname: moverName, effects: [...shields(3), 'take-random', ...shields(4)] }],
    })
    const dealt = mover.locator('.player-hand button.card')
    await expect(dealt.and(mover.locator('[data-effect="shield"]'))).toHaveCount(7, SOON)
    const burgle = dealt.and(mover.locator('[data-kind="burgle"]'))
    await expect(burgle).toHaveCount(1)
    if (touch) {
      await burgle.tap(CLICK)
      await expect(mover.locator('.hand-detail')).toBeVisible()
      await burgle.tap(CLICK)
    } else {
      await burgle.click(CLICK)
    }

    await expect(mover.locator('.status-title')).toHaveText('Burgle who?')
    // The pointer still rests on the card, whose large copy would cover the question.
    await expect(mover.locator('.hand-detail:visible')).toHaveCount(0)
    await expect(mover.locator('.seat[data-aim="yes"]')).toHaveCount(2)
    await screenshot(mover, testInfo, 'target-target')
    await mover.getByRole('button', { name: 'Cancel' }).click(CLICK)
    await expect(mover.locator('.seat-target')).toHaveCount(0)

    if (touch) await burgle.tap(CLICK)
    await (touch ? burgle.tap(CLICK) : burgle.click(CLICK))
    await mover.getByRole('button', { name: new RegExp(`^${victimName}, `) }).click(CLICK)
    await expect(mover.locator('.window-panel')).toBeVisible(SOON)
    await expect(victim.locator('.window-panel')).toContainText(`${moverName} played Burgle`, SOON)
    await expect(victim.locator('.table-turn')).toContainText(`${moverName}’s turn`)
    await screenshot(mover, testInfo, 'target-window')
    await screenshot(victim, testInfo, 'target-window-victim')
    await runOut(request, 'window')

    const pick = mover.locator('.choice-panel[data-mine]')
    await expect(pick).toBeVisible(SOON)
    await pick.locator('.blind-cards button.card').nth(0).click(CLICK)
    await pick.locator('.blind-cards button.card').nth(2).click(CLICK)
    await screenshot(mover, testInfo, 'target-pick')
    await pick.getByRole('button', { name: 'Confirm' }).click(CLICK)
    await expect(pick).toHaveCount(0, SOON)
    await expect(victim.getByRole('log')).toContainText(`${moverName} took 2 cards from you`, SOON)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})

test('with one other player, a card aimed at a player goes to them without asking', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
  await resetRoom(request)
  const touch = !!testInfo.project.use.hasTouch
  const names = ['Host', 'Second'].map((name) => `${name} ${testInfo.project.name}`.slice(0, 16))
  const context = await newContextLike(browser, page, testInfo, baseURL!)
  try {
    const other = await context.newPage()
    guard(other, unexpected)
    const players = [page, other]
    for (const [i, player] of players.entries()) {
      await player.goto('/')
      const box = player.getByRole('textbox', { name: 'Your nickname' })
      await box.fill(names[i])
      await box.press('Enter')
      await expect(player.getByText(`You’re seated as ${names[i]}.`)).toBeVisible()
    }
    await expect(page.getByRole('heading', { name: '2 of 6 are here' })).toBeVisible(SOON)
    await page.getByRole('button', { name: 'Start the game' }).click(CLICK)
    for (const player of players) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
    }
    const turn = (await page.locator('.your-seat').getAttribute('data-turn')) !== null ? 0 : 1
    const [mover, victim] = [players[turn], players[1 - turn]]
    const [moverName, victimName] = [names[turn], names[1 - turn]]

    await rigGame(request, {
      deal: [{ nickname: moverName, effects: ['shield', 'take-random', 'shield'] }],
    })
    await expect(mover.locator('.player-hand button.card')).toHaveCount(3, SOON)
    const burgle = mover.locator('.player-hand button.card[data-kind="burgle"]')
    if (touch) {
      // The first tap only enlarges the card, so a stray one plays nothing.
      await burgle.tap(CLICK)
      await expect(burgle).toHaveAttribute('aria-pressed', 'true')
      await expect(mover.locator('.status-title')).toHaveText('Your turn')
      await burgle.tap(CLICK)
    } else {
      await burgle.click(CLICK)
    }

    await expect(mover.locator('.window-panel')).toContainText(
      `You played Burgle at ${victimName}`,
      SOON,
    )
    await expect(mover.locator('.seat-target')).toHaveCount(0)
    await expect(victim.locator('.window-panel')).toContainText(
      `${moverName} played Burgle at you`,
      SOON,
    )
    await screenshot(mover, testInfo, 'target-only-one')
    await runOut(request, 'window')
    await expect(mover.locator('.choice-panel[data-mine]')).toBeVisible(SOON)
  } finally {
    await context.close()
    await resetRoom(request)
  }
})
