import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, runOut, screenshot } from './support.ts'

// Three browsers start a game on the local server and whoever has the turn plays a card.
let unexpected: string[] = []

// Without Realtime, other browsers hear of a change on the 5 s heartbeat.
const SOON = { timeout: 30_000 }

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

test('the player whose turn it is plays a card, and everyone sees it', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(150_000)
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
      await expect(player.getByRole('button', { name: 'Discard pile, 0 cards' })).toBeVisible()
      if ((await player.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
    }
    expect(turn).toBeGreaterThanOrEqual(0)
    await rigGame(request, { give: [{ nickname: names[turn], effect: 'take-random' }] })
    const mover = players[turn]
    const others = players.filter((_, i) => i !== turn)
    await expect(mover.locator('.status-title')).toHaveText('Your turn')
    await expect(mover.getByRole('timer')).toHaveText(/^[0-2]:\d\d$/)
    for (const other of others) {
      await expect(other.locator('.status-title')).toHaveText(`${names[turn]}’s turn`, SOON)
      await expect(other.getByText(`Waiting for ${names[turn]} to play a card…`)).toBeVisible(SOON)
    }
    await screenshot(mover, testInfo, 'table-your-turn')

    const hand = mover.getByRole('group', { name: 'Your hand' })
    const card = hand.locator('button.card[data-kind="burgle"]').first()
    await expect(card).toBeVisible(SOON)
    if (testInfo.project.use.hasTouch) {
      await card.tap()
      await expect(card).toHaveAttribute('aria-pressed', 'true')
      await card.tap()
    } else {
      await card.click()
    }

    const picker = mover.getByRole('group', { name: /: pick a player\.$/ })
    await expect(picker).toBeVisible()
    const choices = mover.locator('.seat-target')
    await expect(choices).toHaveCount(2)
    // Once the pointer leaves the hand, no enlarged card covers the picker.
    if (!testInfo.project.use.hasTouch) await picker.hover()
    await expect(mover.locator('.hand-detail')).toHaveCount(0)
    await screenshot(mover, testInfo, 'table-target-picker')
    await choices.first().click()
    await expect(picker).toHaveCount(0)

    for (const [i, player] of players.entries()) {
      await expect(player.getByRole('button', { name: /^Discard pile, 1 card, / })).toBeVisible(
        SOON,
      )
      const who = i === turn ? 'You' : names[turn]
      await expect(player.getByRole('log')).toContainText(`${who} played `, SOON)
    }

    const looker = others[0]
    // Each new line stays 5 seconds, then fades; its animation is stepped, not waited for.
    const line = looker.locator('.chat-lines > li[data-fresh]').first()
    const seen = await line.evaluate((el) => {
      const [fade] = el.getAnimations()
      fade.pause()
      return [100, 1_000, 5_000, 5_600].map((ms) => {
        fade.currentTime = ms
        return Number(getComputedStyle(el).opacity)
      })
    })
    expect(seen).toEqual([expect.closeTo(0.6, 1), 1, 1, 0])

    // Anyone can look through the discard pile, newest first, and close it again.
    const pile = looker.getByRole('button', { name: /^Discard pile, [1-9]\d* cards?, / })
    await pile.click()
    const dialog = looker.getByRole('dialog', { name: /^Discard pile/ })
    await expect(dialog).toBeVisible()
    const shown = dialog.getByRole('group', { name: 'Cards in the discard pile, newest first' })
    // Read together, since the pile can change while it is open.
    const topMatches = async () => {
      const label = (await pile.getAttribute('aria-label')) ?? ''
      const [, count, top] = /^Discard pile, (\d+) cards?, (.+) on top/.exec(label) ?? []
      const first = (await shown.locator('button.card').first().getAttribute('aria-label')) ?? ''
      const total = await shown.locator('button.card').count()
      const named = first === top || /^[,:]/.test(first.slice(top?.length ?? 0))
      return !!top && first.startsWith(top) && named && total === Number(count)
    }
    await expect.poll(topMatches, SOON).toBe(true)
    await screenshot(looker, testInfo, 'table-discard-pile')
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(pile).toBeFocused()

    // The turn passes once the cancel window and the pick have both run out.
    await runOut(request, 'window')
    await runOut(request, 'choice')
    await expect(mover.locator('.your-seat')).not.toHaveAttribute('data-turn', /.*/, SOON)
    await expect(mover.locator('.status-title')).toHaveText(/’s turn$/)
    for (const other of others) {
      const seat = other.locator('.seat-slot .seat').filter({ hasText: names[turn] })
      await expect(seat).not.toHaveAttribute('data-turn', /.*/, SOON)
    }
    await screenshot(mover, testInfo, 'table-after-play')
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
