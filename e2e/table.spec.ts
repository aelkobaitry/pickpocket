import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { settled } from './layout.ts'
import { guard, newContextLike, resetRoom, screenshot } from './support.ts'

// Three browsers start a game and a fourth joins during it, but only on the local server.
let unexpected: string[] = []

// Other browsers' changes arrive on the heartbeat (every 5 s) or the poll, since tests run without Realtime.
const SOON = { timeout: 15_000 }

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

async function noSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )
  expect(overflow).toBeLessThanOrEqual(0)
}

test('every player sees the table and their own hand, and a latecomer watches', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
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

    // The first player drew a card when their turn started, so they hold 8 and the others 7.
    const handSizes: number[] = []
    for (const [i, player] of players.entries()) {
      const hand = player.getByRole('group', { name: 'Your hand' })
      await expect(hand).toBeVisible(SOON)
      const mine = player.locator('.your-seat')
      await expect(mine).toContainText(names[i])
      const myTurn = (await mine.getAttribute('data-turn')) !== null
      const cards = hand.locator('button.card[data-face="up"]')
      await expect(cards).toHaveCount(myTurn ? 8 : 7)
      handSizes.push(myTurn ? 8 : 7)
      await expect(player.locator('.status-title')).toHaveText(myTurn ? 'Your turn' : /’s turn$/)

      const seats = player.locator('.seat-slot .seat')
      await expect(seats).toHaveCount(2)
      for (const [j, other] of names.slice(0, 3).entries()) {
        if (j === i) continue
        const seat = seats.filter({ hasText: other })
        await expect(seat).toHaveAttribute('aria-label', new RegExp(`^${other}, [78] cards`))
        await expect(seat.locator('.card-back').first()).toBeVisible()
        await expect(seat.locator('.stack-count')).toHaveText(/^[78]$/)
      }
      await expect(player.getByRole('img', { name: /^Draw pile, \d+ cards$/ })).toBeVisible()
      await expect(player.getByRole('button', { name: 'Discard pile, 0 cards' })).toBeVisible()
      await noSidewaysScroll(player)
    }
    expect(handSizes.sort()).toEqual([7, 7, 8])
    await screenshot(page, testInfo, 'table-3-players')

    const card = page.getByRole('group', { name: 'Your hand' }).locator('button.card').nth(2)
    const label = (await card.getAttribute('aria-label'))!
    const kind = (await card.getAttribute('data-kind'))!
    const text = label.slice(label.indexOf(': ') + 2)
    const detail = page.locator('.hand-detail')
    await expect(detail).toHaveCount(0)
    if (testInfo.project.use.hasTouch) {
      await card.tap()
      await expect(card).toHaveAttribute('aria-pressed', 'true')
    } else {
      // The hand fans out under the pointer, so hover again once the cards have moved.
      await expect(async () => {
        await card.hover()
        await expect(detail).toHaveAttribute('data-card-kind', kind, { timeout: 1_000 })
      }).toPass(SOON)
    }
    await expect(detail).toBeVisible()
    await expect(detail).toContainText(text)
    await screenshot(page, testInfo, 'table-card-enlarged')

    const surface = page.locator('.table-surface')
    const before = await surface.boundingBox()
    await expect(page.locator('.table-spectators')).toHaveCount(0)
    const late = await another()
    await join(late, names[3])
    for (const seer of [page, late]) {
      await expect(seer.locator('.table-spectators')).toHaveText('Spectators: 1', SOON)
    }
    expect(await surface.boundingBox()).toEqual(before)
    await screenshot(page, testInfo, 'table-spectators')
    await expect(late.getByText('A game is on. You’re in for the next one.')).toBeVisible(SOON)
    await expect(late.getByRole('group', { name: 'Your hand' })).toHaveCount(0)
    await expect(late.locator('.seat')).toHaveCount(3)
    await expect(late.locator('.seat-slot .seat')).toHaveCount(2)
    await expect(late.locator('.card-face')).toHaveCount(0)
    await expect(late.getByRole('button', { name: 'Leave' })).toBeVisible()
    await noSidewaysScroll(late)
    await screenshot(late, testInfo, 'table-watcher')
  } finally {
    for (const context of contexts) await context.close()
    // A running game would hold the room for minutes, so the next spec gets an empty one.
    await resetRoom(request)
  }
})

test('a big hand fits a narrow phone', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/previews/hand')
  const cards = page.getByRole('group', { name: 'Your hand' }).locator('button.card')
  await expect(cards).toHaveCount(20)
  await settled(page)
  for (const box of await Promise.all((await cards.all()).map((card) => card.boundingBox()))) {
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(360)
  }
  await noSidewaysScroll(page)
  await screenshot(page, testInfo, 'table-big-hand')
})

test('a hand too big for a narrow phone scrolls sideways in its own row', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/previews/huge')
  const hand = page.getByRole('group', { name: 'Your hand' })
  const cards = hand.locator('button.card')
  await expect(cards).toHaveCount(45)
  await expect(hand).toHaveAttribute('data-scroll')
  expect(await hand.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  const last = cards.last()
  await last.scrollIntoViewIfNeeded()
  await settled(page)
  const box = (await last.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(360)
  await noSidewaysScroll(page)
  await screenshot(page, testInfo, 'table-huge-hand')
})
