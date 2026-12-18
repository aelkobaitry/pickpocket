import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { PHONE_SIZES, TABLE_CHECKS, audit } from './layout.ts'
import { guard, newContextLike, resetRoom, screenshot } from './support.ts'

// Touch targets only grow under a coarse pointer, which the phone project emulates.
test.skip(({ isMobile }) => !isMobile, 'Phone layout checks run in the phone project.')

let unexpected: string[] = []

// Other browsers' changes arrive on the heartbeat (every 5 s) or the poll, since tests run without Realtime.
const SOON = { timeout: 15_000 }

test.beforeEach(({ page }) => {
  unexpected = []
  guard(page, unexpected)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

const PREVIEWS = [
  '3',
  '8',
  'hand',
  'huge',
  'watch',
  'window',
  'choice',
  'give',
  'burn',
  'pick-wait',
  'over',
  'over-tie',
  'over-host',
  'over-watch',
]

for (const mode of PREVIEWS) {
  test(`preview ${mode} fits a phone, upright and on its side`, async ({ page }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto(`/?preview=${mode}`)
      await expect(page.locator('.table-frame')).toBeVisible()
      problems.push(...(await audit(page, size, TABLE_CHECKS)))
      await screenshot(page, testInfo, `layout-${mode}-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })
}

test('a tapped card shows enlarged on screen', async ({ page }) => {
  const problems: string[] = []
  for (const size of PHONE_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/?preview=8')
    await page.locator('.hand > .card').nth(3).tap()
    await expect(page.locator('.hand-detail > .card')).toBeVisible()
    problems.push(...(await audit(page, size, TABLE_CHECKS)))
  }
  expect(problems).toEqual([])
})

test('the cards preview never scrolls sideways', async ({ page }) => {
  const problems: string[] = []
  for (const size of PHONE_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/?preview=cards')
    await expect(page.locator('.preview-cards')).toBeVisible()
    problems.push(...(await audit(page, size, { required: [], inView: [], apart: [] })))
  }
  expect(problems).toEqual([])
})

const SCREEN_PARTS = ['h1', '.panel', '.button', 'input']

test('the join screen fits a phone', async ({ page, request }, testInfo) => {
  await resetRoom(request)
  const problems: string[] = []
  for (const size of PHONE_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/')
    await expect(page.getByRole('textbox', { name: 'Your nickname' })).toBeVisible()
    const checks = { required: SCREEN_PARTS, inView: SCREEN_PARTS, apart: ['.panel'] }
    problems.push(...(await audit(page, size, checks)))
    await screenshot(page, testInfo, `layout-join-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

async function join(page: Page, nickname: string): Promise<void> {
  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  await box.fill(nickname)
  await box.press('Enter')
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
}

test('the lobby fits a phone', async ({ page, request }, testInfo) => {
  await resetRoom(request)
  try {
    await join(page, 'Layout host')
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.reload()
      await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible(SOON)
      const checks = {
        required: [...SCREEN_PARTS.filter((part) => part !== 'input'), '.lobby-seats'],
        inView: SCREEN_PARTS,
        apart: ['.panel'],
      }
      problems.push(...(await audit(page, size, checks)))
      await screenshot(page, testInfo, `layout-lobby-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  } finally {
    await resetRoom(request)
  }
})

test('a live game fits a phone, with the leave question open too', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
  await resetRoom(request)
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
    for (const [i, player] of players.entries()) await join(player, `Layout ${i + 1}`)
    const start = page.getByRole('button', { name: 'Start the game' })
    await expect(start).toBeEnabled(SOON)
    await start.click()

    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.reload()
      await expect(page.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      problems.push(...(await audit(page, size, TABLE_CHECKS)))
      await screenshot(page, testInfo, `layout-game-${size.width}x${size.height}`)

      await page.getByRole('button', { name: 'Leave', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Stay' })).toBeFocused()
      problems.push(...(await audit(page, { ...size, name: `${size.name} leaving` }, TABLE_CHECKS)))
      await screenshot(page, testInfo, `layout-game-leave-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  } finally {
    for (const context of contexts) await context.close()
    // A running game would hold the room for minutes, so the next spec gets an empty one.
    await resetRoom(request)
  }
})
