/// <reference lib="dom" />
/// <reference types="vite/client" />
import { fork } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { test as base, expect } from '@playwright/test'
import type { APIRequestContext, BrowserContext, Page, TestInfo } from '@playwright/test'
import { POLL_ROOMS_MS } from '../src/join/usePolled.ts'
import { CHAT_POLL_MS } from '../src/live/liveChat.ts'
import { HEARTBEAT_MS, WINDOW_POLL_MS } from '../src/live/liveRoom.ts'

const SCREENSHOTS = 'e2e-results/screenshots'

export async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: `${SCREENSHOTS}/${testInfo.project.name}-${name}.png`,
    fullPage: true,
  })
}

function guard(page: Page, unexpected: string[]): void {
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

// Tests run without Realtime, so a browser hears of the others only when it next asks the server. How
// often it really asks is in src/live/asks.test.ts; here it asks many times a second, whatever timer has
// one of these lengths. The previews ask nobody.
const ASKS = [HEARTBEAT_MS, CHAT_POLL_MS, POLL_ROOMS_MS, WINDOW_POLL_MS]
async function askOften(context: BrowserContext): Promise<void> {
  await context.addInitScript((asks) => {
    if (location.pathname.startsWith('/previews/')) return
    const { setTimeout } = window
    window.setTimeout = ((callback: () => void, ms?: number, ...args: []) =>
      setTimeout(callback, asks.includes(ms ?? 0) ? 150 : ms, ...args)) as typeof setTimeout
  }, ASKS)
}

// The server prints what each game came to, which a replayed deal is compared by.
async function startServer(): Promise<{ url: string; server: ChildProcess }> {
  const server = fork('scripts/e2e-server.ts', { execArgv: [], stdio: 'pipe' })
  for (const output of [server.stdout!, server.stderr!]) {
    output.on('data', (text: Buffer) => process.stdout.write(text))
  }
  const port = await new Promise<number>((resolve, reject) => {
    server.once('message', (message) => resolve((message as { port: number }).port))
    server.once('exit', () => reject(new Error('The test server stopped; its output says why')))
  })
  return { url: `http://127.0.0.1:${port}`, server }
}

interface Fixtures {
  // What any page of the test asked of any other host than the test server; must stay empty.
  unexpected: string[]
  // Opens a page for one more person, in a browser context of their own.
  another: () => Promise<Page>
  emptied: void
}

// Every spec takes its test from here. Each worker has its own server and database, so tests run side
// by side and each starts with no rooms.
export const test = base.extend<Fixtures, { server: string }>({
  server: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, run) => {
      const { url, server } = await startServer()
      await run(url)
      // One that crashed is gone already.
      if (server.exitCode !== null || server.signalCode !== null) return
      const gone = once(server, 'exit')
      server.kill('SIGTERM')
      await gone
    },
    { scope: 'worker', timeout: 60_000 },
  ],
  baseURL: ({ server }, run) => run(server),
  emptied: [
    async ({ request }, run) => {
      await run()
      await resetRoom(request)
    },
    { auto: true },
  ],
  unexpected: [
    // oxlint-disable-next-line no-empty-pattern
    async ({}, run) => {
      const unexpected: string[] = []
      await run(unexpected)
      expect(unexpected).toEqual([])
    },
    { auto: true },
  ],
  context: async ({ context }, run) => {
    await askOften(context)
    await run(context)
  },
  page: async ({ page, unexpected }, run) => {
    guard(page, unexpected)
    await run(page)
  },
  another: async ({ browser, page, unexpected, baseURL }, run, testInfo) => {
    const contexts: BrowserContext[] = []
    await run(async () => {
      const context = await browser.newContext({
        baseURL,
        viewport: page.viewportSize(),
        ...(testInfo.project.use.isMobile
          ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
          : {}),
      })
      contexts.push(context)
      await askOften(context)
      const other = await context.newPage()
      guard(other, unexpected)
      return other
    })
    for (const context of contexts) await context.close()
  },
})

// Only scripts/e2e-server.ts answers this; it closes every room after each test.
async function resetRoom(request: APIRequestContext): Promise<void> {
  const reply = await request.post('/__e2e/reset')
  expect(reply.status()).toBe(204)
  expect(new URL(reply.url()).hostname).toBe('127.0.0.1')
}

// From the list, with a nickname filled in.
export async function createRoom(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Create room' }).click({ timeout: 15_000 })
  const dialog = page.getByRole('dialog', { name: 'Create a room' })
  await dialog.getByRole('button', { name: 'Create room' }).click({ timeout: 15_000 })
}

// Goes in at the first room of the list, or makes one when there is none.
export async function enter(page: Page, nickname: string): Promise<void> {
  await page.goto('/')
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  await box.fill(nickname)
  const rows = page.locator('.room-row')
  const none = page.getByRole('heading', { name: 'No public rooms yet' })
  await expect(rows.first().or(none)).toBeVisible()
  if (await none.isVisible()) await createRoom(page)
  else await rows.first().click()
  await expect(box).toHaveCount(0)
}

export interface Rig {
  // Effect types rather than card names, since names change.
  give?: { nickname: string; effect: string }[]
  // Replaces a seat's hand with one card of each effect, in order.
  deal?: { nickname: string; effects: string[] }[]
  emptyDraw?: boolean
  windowMs?: number
  kittyMs?: number
}

// Only scripts/e2e-server.ts answers this; it hands seats the cards a test needs.
export async function rigGame(request: APIRequestContext, rig: Rig): Promise<void> {
  const reply = await request.post('/__e2e/rig', { data: rig })
  expect(reply.status(), await reply.text()).toBe(204)
  expect(new URL(reply.url()).hostname).toBe('127.0.0.1')
}

// The game's clock stands still, so a window, a pick or a turn stays open until a test lets it run
// out here. Waits for the server to reach that phase first, since a play may still be on its way.
export async function runOut(
  request: APIRequestContext,
  phase: 'window' | 'choice',
): Promise<void> {
  await expect
    .poll(
      async () => {
        const reply = await request.post('/__e2e/pass', { data: { phase } })
        return reply.status() === 204 ? 'ran out' : reply.text()
      },
      { timeout: 15_000 },
    )
    .toBe('ran out')
}

// Lets the game run to the next kitty's move or the end of a window, but never past a person.
// Returns the room's version, which goes up with every move.
export async function runKitties(request: APIRequestContext): Promise<string> {
  const reply = await request.post('/__e2e/pass', { data: { phase: 'kitties' } })
  return reply.headers()['x-room-version']
}

export interface Point {
  x: number
  y: number
}

// Where to grab a card in your hand and where to let go so it lands between two later cards.
// Grabs the card at a point where nothing covers it. The hand places a dragged card by the cards'
// untransformed middles, so the distance comes from those.
export async function handDragPoints(
  page: Page,
  from: number,
  between: [number, number],
): Promise<{ start: Point; end: Point }> {
  const { start, middles } = await page.locator('.hand > .card').evaluateAll((els, index) => {
    const card = els[index]
    const box = card.getBoundingClientRect()
    let start = null
    for (let x = box.left + 2; x < box.right && !start; x += 2) {
      const y = box.top + box.height * 0.6
      if (document.elementFromPoint(x, y)?.closest('.card') === card) start = { x, y }
    }
    const middles = els.map((el) => {
      const html = el as HTMLElement
      return html.offsetLeft + html.offsetWidth / 2
    })
    return { start, middles }
  }, from)
  if (!start) throw new Error(`card ${from} of the hand is covered everywhere`)
  const target = (middles[between[0]] + middles[between[1]]) / 2
  return { start, end: { x: start.x + target - middles[from], y: start.y - 10 } }
}

export async function handOrder(page: Page): Promise<string[]> {
  return page
    .locator('.hand > [data-card-id]')
    .evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.cardId ?? ''))
}

// A finger held still long enough to pick a card up, then moved. Playwright's touchscreen only
// taps, so this goes through the browser's own touch input.
export async function touchDrag(
  page: Page,
  start: Point,
  end: Point,
  { release = true }: { release?: boolean } = {},
): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  await touch('touchStart', [start])
  await expect(page.locator('.hand[data-dragging]')).toBeVisible()
  const steps = 8
  for (let k = 1; k <= steps; k++) {
    await touch('touchMove', [
      {
        x: start.x + ((end.x - start.x) * k) / steps,
        y: start.y + ((end.y - start.y) * k) / steps,
      },
    ])
  }
  const lift = async () => {
    await touch('touchEnd', [])
    await cdp.detach()
  }
  if (release) await lift()
  return lift
}

export async function mouseDrag(
  page: Page,
  start: Point,
  end: Point,
  { release = true }: { release?: boolean } = {},
): Promise<() => Promise<void>> {
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 10 })
  const lift = () => page.mouse.up()
  if (release) await lift()
  return lift
}
