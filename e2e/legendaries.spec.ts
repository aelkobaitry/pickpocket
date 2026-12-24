import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, runOut, screenshot } from './support.ts'

// A Burgle played with a Dual Wield is turned back on its player by the target's Counterattack.
let unexpected: string[] = []

const SOON = { timeout: 30_000 }
const LATER = { timeout: 60_000 }
// Long enough that a browser held up between polls doesn't count the window down to 0:00.
const WINDOW_MS = 20_000
// A click otherwise waits for the whole test's timeout, and then the report can't say which one.
const CLICK = { timeout: 15_000 }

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

async function press(card: Locator, touch: boolean): Promise<void> {
  if (touch) {
    await card.tap(CLICK)
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await card.tap(CLICK)
  } else {
    await card.click(CLICK)
  }
}

test('a Dual Wield play is turned back by a Counterattack', async ({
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
    await start.click(CLICK)

    let turn = -1
    for (const [i, player] of players.entries()) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      if ((await player.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
    }
    expect(turn).toBeGreaterThanOrEqual(0)
    const [mover, target] = [0, 1].map((k) => players[(turn + k) % 3])
    const [moverName, targetName] = [0, 1].map((k) => names[(turn + k) % 3])

    await rigGame(request, {
      deal: [
        {
          nickname: moverName,
          effects: ['double', 'take-random', 'shield', 'shield', 'shield', 'shield', 'shield'],
        },
      ],
      give: [{ nickname: targetName, effect: 'reflect' }],
      windowMs: WINDOW_MS,
    })
    // The dealt hand may hold a Dual Wield of its own, so wait for the rigged hand itself.
    await expect(mover.locator('.player-hand button.card[data-effect="shield"]')).toHaveCount(
      5,
      SOON,
    )
    await expect(mover.locator('.player-hand button.card')).toHaveCount(7)
    const wield = mover.locator('.player-hand button.card[data-effect="double"]')
    await expect(wield).toHaveCount(1)
    await expect(target.locator('.player-hand button.card[data-effect="reflect"]')).not.toHaveCount(
      0,
      SOON,
    )

    await press(wield, touch)
    const pairing = mover.getByRole('group', {
      name: /: pick a card from your hand to play with it\.$/,
    })
    await expect(pairing).toBeVisible()
    if (!touch) await pairing.hover(CLICK)
    await expect(mover.locator('.hand-detail')).toHaveCount(0)
    await screenshot(mover, testInfo, 'table-dual-wield-pair')
    await press(mover.locator('.player-hand button.card[data-kind="burgle"]'), touch)
    const picker = mover.getByRole('group', { name: / with .*: pick a player\.$/ })
    await expect(picker).toBeVisible()
    if (!touch) await picker.hover(CLICK)
    await picker.locator('button[data-target-id]', { hasText: targetName }).click(CLICK)

    for (const player of players) {
      await expect(player.locator('.window-panel')).toHaveAttribute('data-state', 'stands', SOON)
    }
    const counter = target.locator('.window-counter')
    await expect(counter).toBeEnabled()
    const reflects = target.locator('.player-hand button.card[data-effect="reflect"]')
    await expect(reflects.first()).toHaveAttribute('data-ready', '')
    await expect(
      target.locator('.player-hand button.card[data-effect="reflect"]:not([data-ready])'),
    ).toHaveCount(0)
    await screenshot(target, testInfo, 'table-counter-window')
    await counter.click(CLICK)

    for (const player of players) {
      await expect(player.locator('.window-panel')).toHaveAttribute('data-state', 'turned', SOON)
    }
    await screenshot(mover, testInfo, 'table-counter-turned')
    await runOut(request, 'window')

    await expect(mover.locator('.window-panel')).toHaveCount(0, LATER)
    await expect(mover.getByRole('log')).toContainText('was turned back on you', SOON)
    await runOut(request, 'choice')
    for (const player of players) {
      await expect(player.locator('.player-hand [data-ready]')).toHaveCount(0, SOON)
    }
    await expect(target.getByRole('log')).toContainText(`You took 2 cards from ${moverName}`, SOON)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
