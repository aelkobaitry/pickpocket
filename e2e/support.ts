import { expect } from '@playwright/test'
import type { APIRequestContext, Browser, BrowserContext, Page, TestInfo } from '@playwright/test'

const SCREENSHOTS = 'e2e-results/screenshots'

export async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: `${SCREENSHOTS}/${testInfo.project.name}-${name}.png`,
    fullPage: true,
  })
}

export function guard(page: Page, unexpected: string[]): void {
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

// Only scripts/e2e-server.ts answers this; it empties the shared room between spec files.
export async function resetRoom(request: APIRequestContext): Promise<void> {
  const reply = await request.post('/__e2e/reset')
  expect(reply.status()).toBe(204)
  expect(new URL(reply.url()).hostname).toBe('127.0.0.1')
}

export interface Rig {
  // Effect types rather than card names, since names change.
  give?: { nickname: string; effect: string }[]
  // Replaces a seat's hand with one card of each effect, in order.
  deal?: { nickname: string; effects: string[] }[]
  emptyDraw?: boolean
  windowMs?: number
  choiceMs?: number
  ownChoiceMs?: number
}

// Only scripts/e2e-server.ts answers this; it hands seats the cards a test needs.
export async function rigGame(request: APIRequestContext, rig: Rig): Promise<void> {
  const reply = await request.post('/__e2e/rig', { data: rig })
  expect(reply.status(), await reply.text()).toBe(204)
  expect(new URL(reply.url()).hostname).toBe('127.0.0.1')
}

export function newContextLike(
  browser: Browser,
  page: Page,
  testInfo: TestInfo,
  baseURL: string,
): Promise<BrowserContext> {
  return browser.newContext({
    baseURL,
    viewport: page.viewportSize(),
    ...(testInfo.project.use.isMobile
      ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
      : {}),
  })
}
