import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { createRoom, guard, newContextLike, resetRoom, screenshot } from './support.ts'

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
    await createRoom(page)
    await expect(page.getByText('You’re seated as Fox.')).toBeVisible(SOON)
    await page.getByRole('button', { name: 'Add kitty' }).click(CLICK)
    await expect(page.getByRole('heading', { name: '2 of 6 are here' })).toBeVisible(SOON)

    // The same nickname again, in a room of its own.
    const second = await another()
    await listWith(second, 'Fox')
    await expect(
      second.getByRole('button', { name: 'Join Fox’s room, host Fox, 2 of 6 seats taken' }),
    ).toBeVisible(SOON)
    await createRoom(second)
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
    await createRoom(maker)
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

test('a code and a link bring friends in, and a link asks before you leave your room', async ({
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
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await listWith(page, 'Fox')
    await createRoom(page)
    await expect(page.getByRole('heading', { name: 'Fox’s room' })).toBeVisible(SOON)
    const code = (await page.locator('.room-code').textContent())!
    expect(code).toMatch(/^[B-DF-HJ-NP-TV-XZ]{5}$/)
    await page.getByRole('button', { name: 'Copy link' }).click(CLICK)
    await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible(SOON)
    const link = await page.evaluate<string>('navigator.clipboard.readText()')
    expect(link).toBe(`${baseURL}/r/${code}`)
    await screenshot(page, testInfo, 'rooms-lobby')

    const friend = await another()
    await listWith(friend, 'Owl')
    await friend.getByRole('button', { name: 'Enter code' }).click(CLICK)
    const box = friend.getByRole('textbox', { name: 'Code' })
    await expect(box).toBeFocused()
    // Vowels are in no code.
    await box.fill('aeiou')
    await box.press('Enter')
    await expect(friend.getByText(/^No open room has the code AEIOU\./)).toBeVisible(SOON)
    await expect(box).toHaveValue('aeiou')
    await screenshot(friend, testInfo, 'rooms-wrong-code')
    await box.fill(code.toLowerCase())
    await box.press('Enter')
    await expect(friend.getByText('You’re seated as Owl.')).toBeVisible(SOON)
    await expect(friend.getByRole('heading', { name: 'Fox’s room' })).toBeVisible()

    const guest = await another()
    await guest.goto(link)
    await expect(guest.getByText('2 of 6 seats taken')).toBeVisible(SOON)
    await guest.getByRole('textbox', { name: 'Your nickname' }).fill('Elk')
    await screenshot(guest, testInfo, 'rooms-invite')
    await guest.getByRole('button', { name: 'Join Fox’s room' }).click(CLICK)
    await expect(guest.getByText('You’re seated as Elk.')).toBeVisible(SOON)
    await expect(guest).toHaveURL('/')
    await guest.reload()
    await expect(guest.getByText('You’re seated as Elk.')).toBeVisible(SOON)

    const fourth = await another()
    await listWith(fourth, 'Yak')
    await createRoom(fourth)
    await expect(fourth.getByRole('heading', { name: 'Yak’s room' })).toBeVisible(SOON)
    const left = (await fourth.locator('.room-code').textContent())!
    const question = fourth.getByRole('dialog', { name: 'Leave Yak’s room?' })
    await fourth.goto(link)
    await expect(question).toContainText('Fox’s room has 3 of 6 seats taken', SOON)
    await screenshot(fourth, testInfo, 'rooms-move')
    await question.getByRole('button', { name: 'Stay here' }).click(CLICK)
    await expect(question).toHaveCount(0)
    await expect(fourth).toHaveURL('/')
    await expect(fourth.getByText('You’re seated as Yak.')).toBeVisible()

    await fourth.goto(link)
    await question.getByRole('button', { name: 'Leave and join' }).click(CLICK)
    await expect(fourth.getByRole('heading', { name: 'Fox’s room' })).toBeVisible(SOON)
    await expect(fourth.getByRole('heading', { name: '4 of 6 are here' })).toBeVisible(SOON)

    // Its last player gone, the room they left has closed.
    const late = await another()
    await late.goto(`/r/${left}`)
    await expect(late.getByRole('heading', { name: 'This room isn’t open' })).toBeVisible(SOON)
    await screenshot(late, testInfo, 'rooms-link-closed')
    await late.getByRole('button', { name: 'See public rooms' }).click(CLICK)
    await expect(late.getByRole('button', { name: /^Join Fox’s room, / })).toBeVisible(SOON)
    await expect(late).toHaveURL('/')
  } finally {
    for (const context of contexts) await context.close()
  }
})

test('a private room stays out of the list until its host opens it', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(90_000)
  const context = await newContextLike(browser, page, testInfo, baseURL!)
  try {
    await listWith(page, 'Fox')
    await page.getByRole('button', { name: 'Create room' }).click(CLICK)
    const dialog = page.getByRole('dialog', { name: 'Create a room' })
    await expect(dialog.getByRole('radio', { name: 'Public' })).toBeChecked()
    await dialog.getByRole('radio', { name: 'Private' }).check(CLICK)
    await screenshot(page, testInfo, 'rooms-create')
    await dialog.getByRole('button', { name: 'Create room' }).click(CLICK)
    const open = page.getByRole('button', { name: 'Public', exact: true })
    const hidden = page.getByRole('button', { name: 'Private', exact: true })
    await expect(hidden).toHaveAttribute('aria-pressed', 'true', SOON)
    const code = (await page.locator('.room-code').textContent())!

    const friend = await context.newPage()
    guard(friend, unexpected)
    await listWith(friend, 'Owl')
    const none = friend.getByRole('heading', { name: 'No public rooms yet' })
    await expect(none).toBeVisible(SOON)

    await open.click(CLICK)
    await expect(open).toHaveAttribute('aria-pressed', 'true', SOON)
    await expect(friend.getByRole('button', { name: /^Join Fox’s room/ })).toBeVisible(SOON)
    await hidden.click(CLICK)
    await expect(hidden).toHaveAttribute('aria-pressed', 'true', SOON)
    await expect(none).toBeVisible(SOON)

    await friend.goto(`/r/${code}`)
    await friend.getByRole('textbox', { name: 'Your nickname' }).fill('Owl')
    await friend.getByRole('button', { name: 'Join Fox’s room' }).click(CLICK)
    await expect(friend.getByText('You’re seated as Owl.')).toBeVisible(SOON)
    // Only the host may switch it.
    await expect(friend.getByText('Private room')).toBeVisible()
    await expect(friend.getByRole('button', { name: 'Public', exact: true })).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('a player the host removes is told, can’t come back, and the next in line sits down', async ({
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
    await createRoom(page)
    await expect(page.getByText('You’re seated as Fox.')).toBeVisible(SOON)
    const code = (await page.locator('.room-code').textContent())!
    const owl = await another()
    await owl.goto(`/r/${code}`)
    await owl.getByRole('textbox', { name: 'Your nickname' }).fill('Owl')
    await owl.getByRole('button', { name: 'Join Fox’s room' }).click(CLICK)
    await expect(page.getByRole('heading', { name: '2 of 6 are here' })).toBeVisible(SOON)
    for (const count of [
      '3 of 6 are here',
      '4 of 6 are here',
      '5 of 6 are here',
      'The table is full',
    ]) {
      await page.getByRole('button', { name: 'Add kitty' }).click(CLICK)
      await expect(page.getByRole('heading', { name: count })).toBeVisible(SOON)
    }
    const late = await another()
    await late.goto(`/r/${code}`)
    await late.getByRole('textbox', { name: 'Your nickname' }).fill('Late')
    await late.getByRole('button', { name: 'Watch Fox’s room' }).click(CLICK)
    await expect(page.getByText('1 watching')).toBeVisible(SOON)
    await screenshot(page, testInfo, 'rooms-host-full')

    await page.getByRole('button', { name: 'Remove Owl' }).click(CLICK)
    const question = page.getByRole('dialog', { name: 'Remove Owl?' })
    await expect(question).toContainText('The next person watching gets the seat.')
    await screenshot(page, testInfo, 'rooms-remove')
    await question.getByRole('button', { name: 'Remove Owl' }).click(CLICK)
    await expect(late.getByText('You’re seated as Late.')).toBeVisible(SOON)

    const notice = 'The host removed you from Fox’s room. You can join any other room.'
    await expect(owl.getByText(notice)).toBeVisible(SOON)
    // Hidden from their list, though it is public.
    await expect(owl.getByRole('heading', { name: 'No public rooms yet' })).toBeVisible(SOON)
    await screenshot(owl, testInfo, 'rooms-removed')
    await owl.getByRole('button', { name: 'Enter code' }).click(CLICK)
    await owl.getByRole('textbox', { name: 'Code' }).fill(code)
    await owl.getByRole('textbox', { name: 'Code' }).press('Enter')
    const refused = 'The host removed you from that room, so you can’t go back in.'
    await expect(owl.getByText(refused)).toBeVisible(SOON)
    await owl.goto(`/r/${code}`)
    await owl.getByRole('button', { name: 'Watch Fox’s room' }).click(CLICK)
    await expect(owl.getByText(refused)).toBeVisible(SOON)
  } finally {
    for (const context of contexts) await context.close()
  }
})
