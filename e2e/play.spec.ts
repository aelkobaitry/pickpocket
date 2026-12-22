import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, screenshot } from './support.ts'

// Three browsers start a game on the local server and whoever has the turn plays a card.
let unexpected: string[] = []

// Without Realtime, other browsers hear of a change on the 5 s heartbeat; a play also waits out
// the 7 s cancel window and maybe a choice, which the browsers' ticks settle.
const SOON = { timeout: 30_000 }
const LATER = { timeout: 45_000 }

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

// Not Adrenaline Rush, whose optional second play would hold the turn for another minute, nor
// City Tax, whose givers get a minute to pick, nor the cards that can pick again and again
// (Rough 'Em Up, Looting Spree, Corpse Explosion). A Giant Shield leaves the discard pile once it
// resolves.
const TARGETED = ['burgle', 'pickpocket', 'burn', 'purify', 'apprehend']
const PREFERRED = [
  ...TARGETED,
  'decoy-trap',
  'counterattack',
  'scavenge',
  'raise-dead',
  'giant-shield',
]

async function pickCard(hand: Locator): Promise<{ card: Locator; targeted: boolean }> {
  for (const kind of PREFERRED) {
    const card = hand.locator(`button.card[data-kind="${kind}"]`).first()
    if ((await card.count()) > 0) return { card, targeted: TARGETED.includes(kind) }
  }
  return { card: hand.locator('button.card').first(), targeted: true }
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
    // A Pickpocket's open pick lasts a minute, longer than this test waits for the turn to pass.
    await rigGame(request, { faceUpChoiceMs: 15_000 })
    const mover = players[turn]
    const others = players.filter((_, i) => i !== turn)
    await expect(mover.getByText('Your turn: play a card.')).toBeVisible()
    await expect(mover.getByRole('timer')).toHaveText(/^[0-2]:\d\d$/)
    for (const other of others) {
      await expect(other.getByText(`Waiting for ${names[turn]} to play a card…`)).toBeVisible(SOON)
    }
    await screenshot(mover, testInfo, 'table-your-turn')

    const hand = mover.getByRole('group', { name: 'Your hand' })
    const { card, targeted } = await pickCard(hand)
    const played = await card.getAttribute('data-kind')
    if (testInfo.project.use.hasTouch) {
      await card.tap()
      await expect(card).toHaveAttribute('aria-pressed', 'true')
      await card.tap()
    } else {
      await card.click()
    }

    if (targeted) {
      const picker = mover.getByRole('group', { name: /: pick a player\.$/ })
      await expect(picker).toBeVisible()
      const choices = picker.locator('button[data-target-id]')
      await expect(choices).toHaveCount(2)
      // Once the pointer leaves the hand, no enlarged card covers the picker.
      if (!testInfo.project.use.hasTouch) await picker.hover()
      await expect(mover.locator('.hand-detail')).toHaveCount(0)
      await screenshot(mover, testInfo, 'table-target-picker')
      await choices.first().click()
      await expect(picker).toHaveCount(0)
    }

    // A Burn sends more cards to the pile, so count at least the one played.
    for (const [i, player] of players.entries()) {
      await expect(
        player.getByRole('button', { name: /^Discard pile, [1-9]\d* cards?, / }),
      ).toBeVisible(SOON)
      const who = i === turn ? 'You' : names[turn]
      await expect(player.getByRole('log')).toContainText(`${who} played `, SOON)
    }

    // Anyone can look through the discard pile, newest first, and close it again. These three can
    // take the only card in the pile back out of it once their window closes.
    if (!['giant-shield', 'scavenge', 'raise-dead'].includes(played ?? '')) {
      const looker = others[0]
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
    }

    // The turn passes once the cancel window, and any choice, has run out.
    await expect(mover.locator('.your-seat')).not.toHaveAttribute('data-turn', /.*/, LATER)
    await expect(mover.locator('.table-turn')).toContainText(/’s turn$/)
    for (const other of others) {
      const seat = other.locator('.seat-slot .seat').filter({ hasText: names[turn] })
      await expect(seat).not.toHaveAttribute('data-turn', /.*/, LATER)
    }
    await screenshot(mover, testInfo, 'table-after-play')
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
