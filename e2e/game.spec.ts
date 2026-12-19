import { expect, test } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Locator, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, screenshot } from './support.ts'

// Three players play a whole game, from the lobby to the result, on dealt-down hands that bring up
// a pick from another hand, gives, a cancel, a Counterattack and a card with nobody to target.
let unexpected: string[] = []

const SOON = { timeout: 30_000 }
const LATER = { timeout: 60_000 }
// A click otherwise waits for the whole test's timeout, and then the report can't say which one.
const CLICK = { timeout: 15_000 }
// Without Realtime a browser hears of a new window on the 5 s heartbeat, so a window someone answers
// opens long; the answer restarts it at the short length, which every other window keeps.
const QUICK_MS = 1_000
const ANSWER_MS = 20_000
// Every pick is made, which ends a choice at once; this only has to outlast the heartbeat.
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
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
}

const hand = (player: Page) => player.locator('.player-hand button.card')
// Effect types rather than card names, since names change.
const held = (player: Page, effect: string) =>
  player.locator(`.player-hand button.card[data-effect="${effect}"]`).first()

async function press(card: Locator, touch: boolean): Promise<void> {
  if (touch) {
    await card.tap(CLICK)
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await card.tap(CLICK)
  } else {
    await card.click(CLICK)
  }
}

// A target of null plays a card that needs one when nobody can be targeted.
async function play(
  player: Page,
  effect: string,
  touch: boolean,
  target?: string | null,
): Promise<void> {
  const yourTurn = player.locator('.play-waiting[data-your-turn]')
  await expect(yourTurn).toHaveText(/^Your turn: play a card\./, LATER)
  await press(held(player, effect), touch)
  if (target !== undefined) {
    const prompt = player.getByRole('group', {
      name: target === null ? /^Nobody can be targeted/ : /: pick a player\.$/,
    })
    await expect(prompt).toBeVisible()
    // Once the pointer leaves the hand, no enlarged card covers the prompt.
    if (!touch) await prompt.hover(CLICK)
    const button =
      target === null
        ? prompt.getByRole('button', { name: 'Play anyway' })
        : prompt.locator('button[data-target-id]', { hasText: target })
    await button.click(CLICK)
  }
  await expect(yourTurn).toHaveCount(0, SOON)
}

async function pick(player: Page, effect: string): Promise<void> {
  const panel = player.locator('.choice-panel[data-mine]')
  await expect(panel).toBeVisible(LATER)
  const card = panel.locator(`.choice-cards button.card[data-effect="${effect}"]`).first()
  await card.click(CLICK)
  await expect(card).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Confirm' }).click(CLICK)
  // The cards lock once the pick is sent, and the panel goes once every pick is in.
  await expect(panel.locator('.choice-cards button.card:enabled')).toHaveCount(0, SOON)
}

async function answer(player: Page, selector: string, request: APIRequestContext): Promise<void> {
  const button = player.locator(selector)
  await expect(button).toBeEnabled(SOON)
  await rigGame(request, { windowMs: QUICK_MS })
  await button.click(CLICK)
  await expect(button).toHaveCount(0, SOON)
}

test('three players play a game from the lobby to the result', async ({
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
    for (const [i, player] of players.entries()) await join(player, names[i])
    await expect(page.getByRole('list', { name: 'Seated' }).getByRole('listitem')).toHaveCount(
      3,
      SOON,
    )
    const start = page.getByRole('button', { name: 'Start the game' })
    await expect(start).toBeEnabled(SOON)
    await start.click(CLICK)

    let turn = -1
    for (const [i, player] of players.entries()) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      if ((await player.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
    }
    expect(turn).toBeGreaterThanOrEqual(0)
    // Clockwise from whoever the shuffle picked to start.
    const [a, b, c] = [0, 1, 2].map((k) => players[(turn + k) % 3])
    const [aName, bName, cName] = [0, 1, 2].map((k) => names[(turn + k) % 3])

    await rigGame(request, {
      deal: [
        { nickname: aName, effects: ['take-chosen', 'take-random', 'cancel', 'shield'] },
        { nickname: bName, effects: ['collect', 'take-random', 'shield', 'shield'] },
        { nickname: cName, effects: ['take-random', 'reflect', 'shield', 'shield'] },
      ],
      emptyDraw: true,
      windowMs: QUICK_MS,
      choiceMs: CHOICE_MS,
    })
    for (const player of players) await expect(hand(player)).toHaveCount(4, SOON)

    await play(a, 'take-chosen', touch, bName)
    await pick(a, 'take-random')
    await expect(a.getByRole('log')).toContainText(`You took a card from ${bName}: `, SOON)
    await expect(hand(a)).toHaveCount(4)
    await expect(hand(b)).toHaveCount(3, SOON)

    await play(b, 'collect', touch)
    await pick(a, 'shield')
    await pick(c, 'shield')
    await expect(b.getByRole('log')).toContainText(`${aName} gave you a card: `, SOON)
    await expect(b.getByRole('log')).toContainText(`${cName} gave you a card: `)
    await expect(b.locator('.player-hand button.card[data-effect="shield"]')).toHaveCount(4)
    for (const player of [a, c]) await expect(hand(player)).toHaveCount(3, SOON)

    await rigGame(request, { windowMs: ANSWER_MS })
    await play(c, 'take-random', touch, aName)
    await answer(a, '.window-alibi', request)
    await expect(c.getByRole('log')).toContainText(/Your .+ was cancelled\./, SOON)
    await expect(hand(a)).toHaveCount(2, SOON)
    await expect(hand(c)).toHaveCount(2)

    // Turned back, the steal takes A's last card.
    await rigGame(request, { windowMs: ANSWER_MS })
    await play(a, 'take-random', touch, cName)
    await answer(c, '.window-counter', request)
    await expect(a.getByRole('log')).toContainText(`was turned back on you, as if ${cName}`, SOON)
    await expect(a.locator('.hand-empty')).toHaveText('You’re out of cards.', SOON)
    await expect(hand(c)).toHaveCount(2, SOON)
    for (const player of [b, c]) {
      const seat = player.locator('.seat-slot .seat').filter({ hasText: aName })
      await expect(seat).toHaveAttribute('data-out', /.*/, SOON)
    }

    // With A out and B shielded, C's steal has nobody to target.
    await play(b, 'shield', touch)
    await play(c, 'take-random', touch, null)
    await expect(c.getByRole('log')).toContainText('Nobody could be targeted.', SOON)
    await play(b, 'shield', touch)
    await play(c, 'shield', touch)

    const heading = (player: Page) => player.getByRole('heading', { level: 2 })
    await expect(heading(b)).toHaveText('You won the game.', LATER)
    for (const player of [a, c]) {
      await expect(heading(player)).toHaveText(`${bName} won the game.`, LATER)
    }
    await expect(c.getByText('You finished 2nd.')).toBeVisible()
    await expect(a.getByText('You finished 3rd.')).toBeVisible()
    for (const player of players) {
      await expect(player.locator('.table-turn')).toContainText('Game over')
      const you = (name: string) => (players.indexOf(player) === names.indexOf(name) ? 'You' : name)
      await expect(
        player.getByRole('list', { name: 'Finishing order' }).getByRole('listitem'),
      ).toHaveText([`1st ${you(bName)}`, `2nd ${you(cName)}`, `3rd ${you(aName)}`])
    }
    await expect(hand(b)).toHaveCount(2)
    for (const [i, player] of players.entries()) {
      await screenshot(player, testInfo, `game-over-${['host', 'second', 'third'][i]}`)
    }
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
