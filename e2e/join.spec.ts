import { expect, test } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'

const SCREENSHOTS = 'e2e-results/screenshots'

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: `${SCREENSHOTS}/${testInfo.project.name}-join-${name}.png`,
    fullPage: true,
  })
}

// This flow joins and leaves, but only on the local server.
let unexpected: string[] = []

function guard(page: Page): void {
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1') {
      unexpected.push(request.url())
    }
  })
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).hostname !== '127.0.0.1') unexpected.push(socket.url())
  })
}

test.beforeEach(({ page }) => {
  unexpected = []
  guard(page)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

test('join, reconnect after a reload, a taken nickname, then leave', async ({
  page,
  browser,
}, testInfo) => {
  const nickname = `Fox ${testInfo.project.name}`.slice(0, 16)

  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  await expect(page.getByText('Nobody has sat down yet.')).toBeVisible()
  await screenshot(page, testInfo, 'empty')

  await box.fill(nickname)
  await box.press('Enter')
  await expect(page.getByRole('heading', { name: `You’re in, ${nickname}` })).toBeVisible()
  await expect(page.getByText('You have a seat at the table.')).toBeVisible()
  await screenshot(page, testInfo, 'in')

  await page.reload()
  await expect(page.getByRole('heading', { name: `You’re in, ${nickname}` })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Your nickname' })).toHaveCount(0)

  const other = await browser.newContext({
    baseURL: new URL('/', page.url()).href,
    viewport: page.viewportSize(),
    ...(testInfo.project.use.isMobile
      ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
      : {}),
  })
  try {
    const second = await other.newPage()
    guard(second)
    await second.goto('/')
    await expect(second.getByRole('list', { name: 'Seated' })).toContainText(nickname)
    await expect(second.getByText('1 of 8 seats taken')).toBeVisible()
    await screenshot(second, testInfo, 'seated')

    const secondBox = second.getByRole('textbox', { name: 'Your nickname' })
    await secondBox.fill(nickname.toUpperCase())
    await second.getByRole('button', { name: 'Take a seat' }).click()
    await expect(second.getByRole('alert')).toHaveText(
      `Someone here is already called ${nickname.toUpperCase()}. Pick another nickname.`,
    )
    await expect(secondBox).toHaveAttribute('aria-invalid', 'true')
    await screenshot(second, testInfo, 'taken')
  } finally {
    await other.close()
  }

  await page.getByRole('button', { name: 'Leave' }).click()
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
