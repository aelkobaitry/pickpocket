import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, runOut, screenshot } from './support.ts'

// A targeted card is cancelled by its target, and a third player cancels the cancel.
let unexpected: string[] = []

const SOON = { timeout: 30_000 }
const LATER = { timeout: 60_000 }
// Long enough that a browser held up between polls doesn't count the window down to 0:00.
const WINDOW_MS = 20_000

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

test('a cancel card cancels a play, and another cancels the cancel', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(180_000)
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
      give: [
        { nickname: moverName, effect: 'take-random' },
        { nickname: targetName, effect: 'cancel' },
        { nickname: names[(turn + 2) % 3], effect: 'cancel' },
      ],
      windowMs: WINDOW_MS,
    })
    const burgle = mover.locator('.player-hand button.card[data-kind="burgle"]').first()
    await expect(burgle).toBeVisible(SOON)
    for (const player of [target, third]) {
      await expect(
        player.locator('.player-hand button.card[data-effect="cancel"]'),
      ).not.toHaveCount(0, SOON)
    }

    if (testInfo.project.use.hasTouch) {
      await burgle.tap()
      await expect(burgle).toHaveAttribute('aria-pressed', 'true')
      await burgle.tap()
    } else {
      await burgle.click()
    }
    const picker = mover.getByRole('group', { name: /: pick a player\.$/ })
    await picker.locator('button[data-target-id]', { hasText: targetName }).click()

    for (const player of players) {
      const panel = player.locator('.window-panel')
      await expect(panel).toHaveAttribute('data-state', 'stands', SOON)
      await expect(panel.getByRole('timer')).toHaveText(/^0:\d\d$/)
    }
    const answer = target.locator('.window-alibi')
    await expect(answer).toBeEnabled()
    // Every cancel card the target holds rises and glows, and nothing they can't answer with.
    const hand = target.locator('.player-hand')
    await expect(hand.locator('button.card[data-ready]')).not.toHaveCount(0)
    await expect(hand.locator('button.card[data-effect="cancel"]:not([data-ready])')).toHaveCount(0)
    await expect(
      hand.locator('button.card[data-ready]:not([data-effect="cancel"], [data-effect="reflect"])'),
    ).toHaveCount(0)
    await screenshot(target, testInfo, 'table-alibi-window')
    await answer.click()

    for (const player of players) {
      const panel = player.locator('.window-panel')
      await expect(panel).toHaveAttribute('data-state', 'cancelled', SOON)
      await expect(panel).toHaveAttribute('data-alibis', '1')
    }
    // The cancel opened a fresh countdown of the full window.
    const timer = target.locator('.window-panel').getByRole('timer')
    await expect(timer).toHaveText(/^0:(1\d|20)$/)
    await expect(third.locator('.window-alibi')).toBeEnabled()
    await expect(target.getByRole('log')).toContainText('You played ')
    await screenshot(third, testInfo, 'table-alibi-cancelled')

    await third.locator('.window-alibi').click()
    for (const player of players) {
      const panel = player.locator('.window-panel')
      await expect(panel).toHaveAttribute('data-state', 'stands', SOON)
      await expect(panel).toHaveAttribute('data-alibis', '2')
    }

    // Two cancels leave the card standing, so it takes cards once the window closes.
    await runOut(request, 'window')
    await expect(mover.locator('.window-panel')).toHaveCount(0, LATER)
    await runOut(request, 'choice')
    await expect(mover.getByRole('log')).toContainText(`You took `, SOON)
    for (const player of players) {
      await expect(player.locator('.player-hand [data-ready]')).toHaveCount(0, SOON)
    }
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
