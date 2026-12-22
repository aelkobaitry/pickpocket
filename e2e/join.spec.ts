import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { STANDARD_DECK } from '../src/rules/standardDeck.ts'
import { CARD_RULINGS } from '../src/rules/rulesText.ts'
import { guard, newContextLike, resetRoom, screenshot } from './support.ts'

// This flow joins and leaves, but only on the local server.
let unexpected: string[] = []

test.beforeEach(async ({ page, request }) => {
  unexpected = []
  guard(page, unexpected)
  await resetRoom(request)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

async function leaveIfIn(page: Page): Promise<void> {
  const leave = page.getByRole('button', { name: 'Leave' })
  if (await leave.isVisible().catch(() => false)) {
    await leave.click({ timeout: 5_000 }).catch(() => {})
  }
}

test('join, reconnect after a reload, a taken nickname, then leave', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const nickname = `Fox ${testInfo.project.name}`.slice(0, 16)

  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  await expect(page.getByText('Nobody has sat down yet.')).toBeVisible()
  await screenshot(page, testInfo, 'join-empty')

  await box.fill(nickname)
  await box.press('Enter')
  try {
    await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible()
    await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
    await screenshot(page, testInfo, 'join-in')

    await page.reload()
    await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Your nickname' })).toHaveCount(0)

    const other = await newContextLike(browser, page, testInfo, baseURL!)
    try {
      const second = await other.newPage()
      guard(second, unexpected)
      await second.goto('/')
      await expect(second.getByRole('list', { name: 'Seated' })).toContainText(nickname)
      await expect(second.getByText('1 of 6 seats taken')).toBeVisible()
      await screenshot(second, testInfo, 'join-seated')

      const secondBox = second.getByRole('textbox', { name: 'Your nickname' })
      await secondBox.fill(nickname.toUpperCase())
      await second.getByRole('button', { name: 'Take a seat' }).click()
      await expect(second.getByRole('alert')).toHaveText(
        `Someone here is already called ${nickname.toUpperCase()}. Pick another nickname.`,
      )
      await expect(secondBox).toHaveAttribute('aria-invalid', 'true')
      await screenshot(second, testInfo, 'join-taken')
    } finally {
      await other.close()
    }
  } finally {
    await leaveIfIn(page)
  }

  await expect(page.getByRole('textbox', { name: 'Your nickname' })).toHaveValue(nickname)
  await expect(page.getByText('Nobody has sat down yet.')).toBeVisible()
})

test('the join screen fits a narrow phone without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Your nickname' })).toBeVisible()
  const overflow = await page.evaluate(
    'document.documentElement.scrollWidth - document.documentElement.clientWidth',
  )
  expect(overflow).toBeLessThanOrEqual(0)
  for (const target of [
    page.getByRole('textbox', { name: 'Your nickname' }),
    page.getByRole('button', { name: 'Take a seat' }),
  ]) {
    const box = await target.boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(44)
  }
})

test('How to play opens from the join screen as a book and closes again', async ({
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
