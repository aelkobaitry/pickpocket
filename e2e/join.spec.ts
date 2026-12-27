import { expect, test } from '@playwright/test'
import { STANDARD_DECK } from '../src/rules/standardDeck.ts'
import { CARD_RULINGS } from '../src/rules/rulesText.ts'
import { guard, newContextLike, resetRoom, screenshot } from './support.ts'

// These flows join and leave, but only on the local server.
let unexpected: string[] = []

test.beforeEach(async ({ page, request }) => {
  unexpected = []
  guard(page, unexpected)
  await resetRoom(request)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

test('create, reconnect after a reload, a taken nickname, then leave', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const nickname = `Fox ${testInfo.project.name}`.slice(0, 16)
  const other = `Owl ${testInfo.project.name}`.slice(0, 16)

  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  const none = page.getByRole('heading', { name: 'No public rooms yet' })
  await expect(none).toBeVisible()
  await screenshot(page, testInfo, 'rooms-empty')

  await box.fill(nickname)
  await page.getByRole('button', { name: 'Create room' }).click()
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
  await screenshot(page, testInfo, 'rooms-in')

  await page.reload()
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
  await expect(box).toHaveCount(0)

  const context = await newContextLike(browser, page, testInfo, baseURL!)
  try {
    const second = await context.newPage()
    guard(second, unexpected)
    await second.goto('/')
    const row = second.getByRole('button', {
      name: `Join ${nickname}’s room, host ${nickname}, 1 of 6 seats taken`,
    })
    await expect(row).toBeVisible()
    await screenshot(second, testInfo, 'rooms-one')

    await second.getByRole('textbox', { name: 'Your nickname' }).fill(nickname.toUpperCase())
    await row.click()
    const dialog = second.getByRole('dialog', { name: 'Pick another nickname' })
    await expect(dialog).toContainText(
      `Someone in ${nickname}’s room is already called ${nickname.toUpperCase()}.`,
    )
    const again = dialog.getByRole('textbox', { name: 'Your nickname' })
    await expect(again).toBeFocused()
    await screenshot(second, testInfo, 'rooms-taken')
    await second.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    await row.click()
    await again.fill(other)
    await again.press('Enter')
    await expect(second.getByText(`You’re seated as ${other}.`)).toBeVisible()

    // The room outlives whoever made it, and closes with its last player.
    await page.getByRole('button', { name: 'Leave' }).click()
    await expect(box).toHaveValue(nickname)
    await expect(
      page.getByRole('button', { name: `Join ${nickname}’s room, host ${other}, 1 of 6` }),
    ).toBeVisible()
    await second.getByRole('button', { name: 'Leave' }).click()
    await expect(second.getByRole('heading', { name: 'No public rooms yet' })).toBeVisible()
    await expect(none).toBeVisible({ timeout: 15_000 })
  } finally {
    await context.close()
  }
})

test('the room list fits a narrow phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Your nickname' })).toBeVisible()
  const overflow = await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )
  expect(overflow).toBeLessThanOrEqual(0)
  for (const target of [
    page.getByRole('textbox', { name: 'Your nickname' }),
    page.getByRole('button', { name: 'Create room' }),
  ]) {
    const box = await target.boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(44)
  }
})

test('How to play opens from the room list as a book and closes again', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const open = page.getByRole('button', { name: 'How to play' })
  const dialog = page.getByRole('dialog', { name: 'How to play' })
  const book = dialog.getByRole('group', { name: 'Rule book' })
  await open.click()
  await expect(dialog).toBeVisible()
  await expect(book).toBeFocused()
  await expect(page.locator('main')).toHaveAttribute('inert', '')
  await expect(page.locator('.book-viewer')).toHaveAttribute('data-phase', 'open')
  await expect(dialog.getByRole('heading', { name: 'Contents' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByRole('heading', { name: 'The table' })).toBeVisible()

  const seen = new Set<string>()
  for (let turns = 0; turns < 60; turns++) {
    await expect(page.locator('.book:not([data-turning])')).toBeVisible()
    for (const item of await dialog.locator('.book-slot li[data-kind]').all()) {
      seen.add((await item.getAttribute('data-kind'))!)
    }
    if (
      (await dialog.getByRole('button', { name: 'Next' }).getAttribute('aria-disabled')) === 'true'
    ) {
      break
    }
    const before = await page.locator('.book-count').textContent()
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.book-count')).not.toHaveText(before ?? '')
  }
  expect([...seen].sort()).toEqual(STANDARD_DECK.map(({ def }) => def.kind).sort())
  const last = STANDARD_DECK.at(-1)!.def
  await expect(dialog.locator(`li[data-kind="${last.kind}"]`)).toContainText(last.name)
  await expect(dialog.locator(`li[data-kind="${last.kind}"]`)).toContainText(last.text)
  await expect(dialog.locator(`li[data-kind="${last.kind}"]`)).not.toContainText(
    CARD_RULINGS[last.kind],
  )
  await screenshot(page, testInfo, 'join-how-to-play')

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()

  await open.click()
  await expect(page.locator('.book-viewer')).toHaveAttribute('data-phase', 'open')
  await page.locator('.book-viewer').click({ position: { x: 2, y: 2 } })
  await expect(dialog).toHaveCount(0)

  await open.click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Your nickname' })).toBeVisible()
})
