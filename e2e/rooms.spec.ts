import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, screenshot } from './support.ts'

// Two rooms at the same time, one of them with a game someone comes to watch.
let unexpected: string[] = []

const SOON = { timeout: 15_000 }
const CLICK = { timeout: 15_000 }

test.beforeEach(async ({ page, request }) => {
  unexpected = []
  guard(page, unexpected)
  await resetRoom(request)
})

test.afterEach(async ({ request }) => {
  await resetRoom(request)
  expect(unexpected).toEqual([])
})

async function listWith(page: Page, nickname: string): Promise<void> {
  await page.goto('/')
  await page.getByRole('textbox', { name: 'Your nickname' }).fill(nickname)
}

test('two rooms go on side by side, and a game can be watched from the list', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000)
  const contexts: BrowserContext[] = []
  async function another(): Promise<Page> {
    const context = await newContextLike(browser, page, testInfo, baseURL!)
    contexts.push(context)
    const other = await context.newPage()
    guard(other, unexpected)
    return other
  }

  try {
    await listWith(page, 'Fox')
    await page.getByRole('button', { name: 'Create room' }).click(CLICK)
    await expect(page.getByText('You’re seated as Fox.')).toBeVisible(SOON)
    await page.getByRole('button', { name: 'Add kitty' }).click(CLICK)
    await expect(page.getByRole('heading', { name: '2 of 6 are here' })).toBeVisible(SOON)

    // The same nickname again, in a room of its own.
    const second = await another()
    await listWith(second, 'Fox')
    await expect(
      second.getByRole('button', { name: 'Join Fox’s room, host Fox, 2 of 6 seats taken' }),
    ).toBeVisible(SOON)
    await second.getByRole('button', { name: 'Create room' }).click(CLICK)
    await expect(second.getByRole('heading', { name: '1 of 6 are here' })).toBeVisible(SOON)

    const third = await another()
    await listWith(third, 'Owl')
    const open = third.getByRole('region', { name: 'Open rooms' })
    await expect(open.getByRole('button')).toHaveCount(2, SOON)
    // Fullest first.
    await expect(open.getByRole('button').first()).toHaveAccessibleName(/2 of 6 seats taken$/)
    await expect(open.getByRole('button').last()).toHaveAccessibleName(/^Join Fox’s room 2, /)

    await page.getByRole('button', { name: 'Start the game' }).click(CLICK)
    await expect(page.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
    await expect(second.getByRole('heading', { name: '1 of 6 are here' })).toBeVisible()

    const watch = third
      .getByRole('region', { name: 'Playing or full' })
      .getByRole('button', { name: 'Watch Fox’s room, host Fox, 2 of 6 seats taken, a game is on' })
    await expect(watch).toBeVisible(SOON)
    await screenshot(third, testInfo, 'rooms-two')
    await watch.click(CLICK)
    await expect(third.locator('.table-frame')).toBeVisible(SOON)
    await expect(page.getByText('Spectators: 1')).toBeVisible(SOON)
    await expect(third.getByRole('group', { name: 'Your hand' })).toHaveCount(0)
  } finally {
    for (const context of contexts) await context.close()
  }
})

test('a room that closes just before you press it says so and leaves the list', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const context = await newContextLike(browser, page, testInfo, baseURL!)
  try {
    const maker = await context.newPage()
    guard(maker, unexpected)
    await listWith(maker, 'Fox')
    await maker.getByRole('button', { name: 'Create room' }).click(CLICK)
    await expect(maker.getByText('You’re seated as Fox.')).toBeVisible(SOON)

    await listWith(page, 'Owl')
    const row = page.getByRole('button', { name: /^Join Fox’s room/ })
    await expect(row).toBeVisible(SOON)
    // The page keeps being shown this list until its press finds the room gone.
    const stale = await (await page.request.get('/api/rooms')).json()
    let pressed = false
    await page.route('**/api/rooms', (route) =>
      pressed ? route.continue() : route.fulfill({ json: stale }),
    )
    await page.route('**/api/join', (route) => {
      pressed = true
      return route.continue()
    })
    await maker.getByRole('button', { name: 'Leave' }).click(CLICK)
    await expect(maker.getByRole('heading', { name: 'No public rooms yet' })).toBeVisible(SOON)

    await row.click(CLICK)
    await expect(page.getByText('That room just closed.')).toBeFocused(SOON)
    await expect(page.getByRole('heading', { name: 'No public rooms yet' })).toBeVisible(SOON)
    await screenshot(page, testInfo, 'rooms-closed')
  } finally {
    await context.close()
  }
})
