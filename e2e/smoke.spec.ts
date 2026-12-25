import { readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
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

// What only the previews say, checked against both builds so the list can't go stale unnoticed.
const PREVIEW_ONLY = ['Pickpocket preview', 'preview-nav', 'preview-cards', 'Magpie', 'Raven']

function builtText(folder: string): string {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => ['.html', '.js', '.css'].includes(extname(file)))
    .map((file) => readFileSync(join(folder, file), 'utf8'))
    .join('\n')
}

test('the live build holds nothing of the previews', () => {
  const live = builtText('dist')
  const previews = builtText('dist-previews')
  expect(PREVIEW_ONLY.filter((text) => !previews.includes(text))).toEqual([])
  expect(PREVIEW_ONLY.filter((text) => live.includes(text))).toEqual([])
})

test('a preview address on the live build opens the game', async ({ page }) => {
  for (const path of ['/?preview=6', '/?preview=force-field']) {
    await page.goto(path)
    await expect(page.getByRole('textbox', { name: 'Your nickname' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Previews' })).toHaveCount(0)
  }
})

// People were sent links with ?ui=v2 while today's look was being tried out.
test('an old ?ui=v2 link opens the same game as any other', async ({ page }) => {
  await page.goto('/?ui=v2')
  await expect(page.getByRole('button', { name: 'Take a seat' })).toBeVisible()
  await expect(page.locator('.join-fan')).toHaveCount(1)
})

for (const name of ['3', '6', 'cards', 'combo', 'discard', 'your-turn', 'how-to-play']) {
  test(`preview ${name}`, async ({ page }, testInfo) => {
    await page.goto(`/previews/${name}`)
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
