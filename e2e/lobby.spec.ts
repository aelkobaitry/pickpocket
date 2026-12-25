import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { guard, newContextLike, resetRoom, screenshot } from './support.ts'

// Three browsers join and start a game, but only on the local server.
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
  await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
}

test('the host can start once two are seated and every browser leaves the lobby', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(90_000)
  const [hostName, secondName, thirdName] = ['Host', 'Second', 'Third'].map((name) =>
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
    const host = page
    const start = host.getByRole('button', { name: 'Start the game' })
    await join(host, hostName)
    await expect(host.getByRole('list', { name: 'Seated' }).getByRole('listitem')).toHaveText([
      `${hostName}hostyou`,
    ])
    await expect(start).toBeDisabled()
    await expect(host.getByText('Needs 2 players to start, 1 seated.')).toBeVisible()

    const second = await another()
    await join(second, secondName)
    await expect(second.getByText(`Waiting for ${hostName} to start.`)).toBeVisible()
    await expect(start).toBeEnabled(SOON)
    await expect(host.getByText('2 of 6 seats taken · nobody watching')).toBeVisible()
    await expect(host.getByText(/Needs \d players/)).toHaveCount(0)
    await screenshot(host, testInfo, 'lobby-host-2-seated')

    const third = await another()
    await join(third, thirdName)
    await expect(host.getByText('3 of 6 seats taken · nobody watching')).toBeVisible(SOON)
    await expect(start).toBeEnabled()
    await screenshot(host, testInfo, 'lobby-host-3-seated')
    await expect(second.getByText('3 of 6 seats taken · nobody watching')).toBeVisible(SOON)
    await expect(second.getByText(`Waiting for ${hostName} to start.`)).toBeVisible()
    await expect(second.getByRole('button', { name: 'Start the game' })).toHaveCount(0)
    await screenshot(second, testInfo, 'lobby-guest')

    await start.click()
    for (const browserPage of [host, second, third]) {
      await expect(browserPage.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
    }
    await screenshot(host, testInfo, 'lobby-game-started')
  } finally {
    for (const context of contexts) await context.close()
    // A running game would hold the room for minutes, so the next spec gets an empty one.
    await resetRoom(request)
  }
})
