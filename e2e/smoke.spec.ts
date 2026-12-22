import { expect, test } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'

const SCREENSHOTS = 'e2e-results/screenshots'

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: `${SCREENSHOTS}/${testInfo.project.name}-${name}.png`,
    fullPage: true,
  })
}

// The smoke flow only reads, and only from the local server: it must never join, start, act or leave.
const WRITES = /^\/api\/(join|start|action|leave)$/
let unexpected: string[] = []

test.beforeEach(({ page }) => {
  unexpected = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (!url.protocol.startsWith('http')) return
    if (url.hostname !== '127.0.0.1' || WRITES.test(url.pathname)) unexpected.push(request.url())
  })
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).hostname !== '127.0.0.1') unexpected.push(socket.url())
  })
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

test('opens the table against the local server', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Pickpocket' })).toBeVisible()
  // Without Supabase settings the browser lives on polls.
  await expect(page.getByRole('status')).toHaveAttribute('data-connection', 'polling')
  await expect(page.getByRole('heading', { name: 'At the table' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Your nickname' })).toBeVisible()
  await screenshot(page, testInfo, 'home')
})

test('the view endpoint answers a watcher', async ({ request }) => {
  const reply = await request.get('/api/view')
  expect(reply.status()).toBe(200)
  const body = await reply.json()
  expect(body.you).toBeNull()
  expect(body.game).toBeNull()
})

for (const name of ['3', '6', 'cards', 'combo', 'discard', 'your-turn', 'how-to-play']) {
  test(`preview ${name}`, async ({ page }, testInfo) => {
    await page.goto(`/?preview=${name}`)
    await expect(page.getByRole('navigation', { name: 'Previews' })).toBeVisible()
    if (name === 'how-to-play') {
      await expect(page.locator('.book-viewer')).toHaveAttribute('data-phase', 'open')
    }
    await expect
      .poll(() => page.evaluate(() => [...document.images].every((img) => img.complete)))
      .toBe(true)
    await screenshot(page, testInfo, `preview-${name}`)
  })
}
