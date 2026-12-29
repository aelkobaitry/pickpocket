import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { enter, guard, newContextLike, resetRoom, screenshot } from './support.ts'

let unexpected: string[] = []

// Tests run without Realtime, so what others say arrives on the chat's poll, every 5 s.
const SOON = { timeout: 15_000 }

test.beforeEach(async ({ page, request }) => {
  unexpected = []
  guard(page, unexpected)
  await resetRoom(request)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

const button = (page: Page) => page.getByRole('button', { name: 'Chat', exact: true })
const field = (page: Page) => page.getByRole('textbox', { name: 'Message the table' })
const said = (page: Page) => page.locator('.chat-said')

async function say(page: Page, text: string): Promise<void> {
  // One or the other, once the lobby is there.
  await expect(button(page).or(field(page))).toBeVisible()
  if (await button(page).isVisible()) await button(page).click()
  await field(page).fill(text)
  await field(page).press('Enter')
}

test('two people talk in the lobby, and the chat goes with them into the game', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(90_000)
  const contexts: BrowserContext[] = []
  try {
    const wren = page
    await enter(wren, 'Wren')
    await say(wren, 'anyone <b>here</b>?')
    await expect(said(wren)).toHaveText(['You: anyone <b>here</b>?'])

    // Whoever comes later reads what was said before.
    const context = await newContextLike(browser, page, testInfo, baseURL!)
    contexts.push(context)
    const magpie = await context.newPage()
    guard(magpie, unexpected)
    await enter(magpie, 'Magpie')
    await expect(said(magpie)).toHaveText(['Wren: anyone <b>here</b>?'], SOON)
    await say(magpie, 'me')
    await expect(said(wren)).toHaveText(['You: anyone <b>here</b>?', 'Magpie: me'], SOON)
    await screenshot(wren, testInfo, 'chat-lobby')

    // The server's clock stands still here, so a third message is one too many for this second.
    await say(magpie, 'start it')
    await expect(said(magpie).last()).toHaveText('You: start it')
    await say(magpie, 'now')
    await expect(magpie.getByRole('alert').filter({ hasText: 'too fast' })).toBeVisible()
    await expect(field(magpie)).toHaveValue('now')

    await wren.getByRole('button', { name: 'Start the game' }).click()
    for (const player of [wren, magpie]) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
    }
    // What was half written is still there, and so is all that was said.
    await button(magpie).click()
    await expect(field(magpie)).toHaveValue('now')
    await say(wren, 'good luck')
    const all = ['You: anyone <b>here</b>?', 'Magpie: me', 'Magpie: start it', 'You: good luck']
    await expect(said(wren)).toHaveText(all, SOON)
    await wren.reload()
    await expect(said(wren)).toHaveText(all, SOON)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
