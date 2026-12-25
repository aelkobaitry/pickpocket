import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, rigGame, runOut, screenshot } from './support.ts'

// Three players play a dealt-down game to its end while a fourth waits, then the host plays again.
let unexpected: string[] = []

const SOON = { timeout: 30_000 }
const LATER = { timeout: 60_000 }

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

async function playOnly(player: Page, touch: boolean): Promise<void> {
  const card = player.locator('.player-hand button.card')
  await expect(card).toHaveCount(1, SOON)
  await expect(player.locator('.your-seat')).toHaveAttribute('data-turn', /.*/, LATER)
  if (touch) {
    await card.tap()
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await card.tap()
  } else {
    await card.click()
  }
}

const gameNumber = async (player: Page) =>
  Number((await player.locator('.table-game').textContent())?.replace(/\D/g, ''))

test('the result shows to everyone, someone who waited gets a seat, and the host plays again', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(240_000)
  const touch = !!testInfo.project.use.hasTouch
  const names = ['Host', 'Second', 'Third', 'Late'].map((name) =>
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
    const first = await gameNumber(page)

    const late = await another()
    await join(late, names[3])
    await expect(late.getByText('A game is on. You’re in for the next one.')).toBeVisible(SOON)
    await expect(late.getByRole('group', { name: 'Your hand' })).toHaveCount(0)

    const [mover, next, last] = [0, 1, 2].map((k) => players[(turn + k) % 3])
    const [moverName, nextName, lastName] = [0, 1, 2].map((k) => names[(turn + k) % 3])
    await rigGame(request, {
      deal: [
        { nickname: moverName, effects: ['shield'] },
        { nickname: nextName, effects: ['shield'] },
        { nickname: lastName, effects: ['shield', 'shield'] },
      ],
      emptyDraw: true,
    })
    await playOnly(mover, touch)
    await runOut(request, 'window')
    await expect(mover.getByText('You’re out of cards.').first()).toBeVisible(LATER)
    await playOnly(next, touch)
    await runOut(request, 'window')

    const heading = (player: Page) => player.getByRole('heading', { level: 2 })
    await expect(heading(last)).toHaveText('You won the game.', LATER)
    for (const player of [mover, next, late]) {
      await expect(heading(player)).toHaveText(`${lastName} won the game.`, LATER)
    }
    await expect(next.getByText('You finished 2nd.')).toBeVisible()
    await expect(mover.getByText('You finished 3rd.')).toBeVisible()
    const order = late.getByRole('list', { name: 'Finishing order' }).getByRole('listitem')
    await expect(order).toHaveText([`1st ${lastName}`, `2nd ${nextName}`, `3rd ${moverName}`])
    for (const player of [...players, late]) {
      await expect(player.getByText('Game over')).toBeVisible()
      const won = player === last ? 'You won the game.' : `${lastName} won the game.`
      await expect(player.getByRole('log')).toContainText(won)
    }

    // The game is over, so the one who waited now has a seat in the next.
    await expect(late.getByText('You have a seat in the next game.')).toBeVisible(SOON)
    await expect(late.locator('.over-seated')).toContainText('and you.')
    for (const player of [...players.slice(1), late]) {
      await expect(
        player.getByText(`Waiting for ${names[0]} to go back to the lobby.`),
      ).toBeVisible(SOON)
    }
    await screenshot(page, testInfo, 'table-over')
    await screenshot(late, testInfo, 'table-over-late')

    const back = page.getByRole('button', { name: 'Back to lobby' })
    await expect(back).toBeEnabled(SOON)
    await back.click()

    // Everyone is in the lobby, the newcomer too, each in the seat they will play from.
    for (const player of [...players, late]) {
      await expect(player.getByRole('heading', { name: /^Lobby:/ })).toBeVisible(LATER)
      const seated = player.getByRole('list', { name: 'Seated' }).getByRole('listitem')
      await expect(seated).toHaveCount(4)
    }
    await screenshot(page, testInfo, 'table-over-lobby')
    const startNext = page.getByRole('button', { name: 'Start the game' })
    await expect(startNext).toBeEnabled(SOON)
    await startNext.click()

    for (const player of [...players, late]) {
      await expect(player.locator('.table-game')).toHaveText(`Game ${first + 1}`, LATER)
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      await expect(player.getByRole('list', { name: 'Finishing order' })).toHaveCount(0)
    }
    await expect(page.locator('.seat')).toHaveCount(3)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})

for (const name of ['over', 'over-host', 'over-watch']) {
  test(`preview ${name}`, async ({ page }, testInfo) => {
    await page.goto(`/previews/${name}`)
    await expect(page.getByRole('list', { name: 'Finishing order' })).toBeVisible()
    await screenshot(page, testInfo, `preview-${name}`)
  })
}
