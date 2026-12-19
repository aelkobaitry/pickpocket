import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, screenshot } from './support.ts'

// A City Tax has both others pick a card to give, then a Pickpocket picks a card from another hand.
let unexpected: string[] = []

const SOON = { timeout: 30_000 }
const LATER = { timeout: 60_000 }
// Nobody answers the windows here, so they stay short; the choice outlasts the 5 s heartbeat that
// tells a browser without Realtime that it has cards to pick.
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

async function playAt(player: Page, card: Locator, target: string, touch: boolean) {
  if (touch) {
    await card.tap()
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await card.tap()
  } else {
    await card.click()
  }
  const picker = player.getByRole('group', { name: /: pick a player\.$/ })
  await picker.locator('button[data-target-id]', { hasText: target }).click()
}

async function nameOf(card: Locator): Promise<string> {
  return (await card.locator('.card-name').textContent()) ?? ''
}

test('a give and a take are picked in the choice panel', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(240_000)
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
    const [moverName, targetName, thirdName] = [0, 1, 2].map((k) => names[(turn + k) % 3])

    await rigGame(request, {
      give: [{ nickname: moverName, effect: 'collect' }],
      windowMs: WINDOW_MS,
      choiceMs: CHOICE_MS,
    })
    const tax = mover.locator('.player-hand button.card[data-effect="collect"]').first()
    await expect(tax).toBeVisible(SOON)
    await expect(hand(target)).toHaveCount(7)
    if (touch) {
      await tax.tap()
      await expect(tax).toHaveAttribute('aria-pressed', 'true')
      await tax.tap()
    } else {
      await tax.click()
    }

    const gives = [target, third].map((giver) =>
      giver.getByRole('region', { name: `Pick 1 card to give to ${moverName}.` }),
    )
    for (const give of gives) {
      await expect(give).toBeVisible(LATER)
      await expect(give.locator('.choice-cards button.card')).toHaveCount(7)
    }
    const collecting = mover.locator('.choice-panel')
    // Givers are listed in seat order, which is join order here, not clockwise from the mover.
    const [firstGiver, secondGiver] = names.filter((_, i) => i !== turn)
    await expect(collecting).toContainText(
      `Waiting for ${firstGiver} and ${secondGiver} to each pick 1 card to give to you…`,
      SOON,
    )
    await expect(collecting.locator('.choice-cards')).toHaveCount(0)

    const given: string[] = []
    for (const [k, give] of gives.entries()) {
      const card = give.locator('.choice-cards button.card').nth(k + 1)
      await card.click()
      await expect(card).toHaveAttribute('aria-pressed', 'true')
      given.push(await nameOf(card))
      await expect(give).toContainText('1 of 1 picked')
      if (k === 0) await screenshot(target, testInfo, 'table-choice-give')
      await give.getByRole('button', { name: 'Confirm' }).click()
    }

    // Only the receiver's log names the cards it was given.
    await expect(mover.getByRole('log')).toContainText(
      `${targetName} gave you a card: ${given[0]}.`,
      SOON,
    )
    await expect(mover.getByRole('log')).toContainText(`${thirdName} gave you a card: ${given[1]}.`)
    await expect(target.getByRole('log')).toContainText(`You gave ${moverName} a card.`, SOON)
    await expect(third.getByRole('log')).toContainText(
      `${targetName} gave ${moverName} a card.`,
      SOON,
    )
    await expect(target.locator('.choice-panel')).toHaveCount(0, SOON)
    // The target gave one of seven, then the turn passes to them and they draw one.
    await expect(target.locator('.your-seat')).toHaveAttribute('data-turn', /.*/, SOON)
    await expect(hand(target)).toHaveCount(7, SOON)
    await expect(hand(mover)).toHaveCount(9)

    await rigGame(request, { give: [{ nickname: targetName, effect: 'take-chosen' }] })
    const pickpocket = target.locator('.player-hand button.card[data-effect="take-chosen"]').first()
    await expect(pickpocket).toBeVisible(SOON)
    await expect(hand(third)).toHaveCount(6)
    await playAt(target, pickpocket, thirdName, touch)

    const take = target.getByRole('region', {
      name: `Pick 1 card to take from ${thirdName}’s hand.`,
    })
    await expect(take).toBeVisible(LATER)
    const theirs = take.locator('.choice-cards button.card')
    await expect(theirs).toHaveCount(6)
    const waiting = third.locator('.choice-panel')
    await expect(waiting).toContainText(
      `Waiting for ${targetName} to pick 1 card to take from your hand…`,
      SOON,
    )
    // Only the picker sees the cards; the owner and everyone else see none of them.
    for (const other of [mover, third]) {
      await expect(other.locator('.choice-panel .choice-cards')).toHaveCount(0)
    }
    const takenId = await theirs.nth(2).getAttribute('data-card-id')
    await theirs.nth(2).click()
    await screenshot(target, testInfo, 'table-choice-take')
    await take.getByRole('button', { name: 'Confirm' }).click()

    await expect(target.getByRole('log')).toContainText(`You took a card from ${thirdName}: `, SOON)
    await expect(third.getByRole('log')).toContainText(`${targetName} took a card from you.`, SOON)
    await expect(mover.getByRole('log')).toContainText(
      `${targetName} took a card from ${thirdName}.`,
      SOON,
    )
    // The turn then passes to the third player: seven, less one given and one taken, plus a draw.
    await expect(third.locator('.your-seat')).toHaveAttribute('data-turn', /.*/, SOON)
    await expect(hand(third)).toHaveCount(6, SOON)
    await expect(third.locator(`.player-hand [data-card-id="${takenId}"]`)).toHaveCount(0)
    // Seven, less the Pickpocket played, plus the card taken.
    await expect(hand(target)).toHaveCount(7)
    await expect(target.locator(`.player-hand [data-card-id="${takenId}"]`)).toHaveCount(1, SOON)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
