import { defineConfig } from '@playwright/test'

// A flow runs once, on the screen where more can go wrong for it: a tap to enlarge and one to play, or
// a pointer that raises cards. layout.spec.ts holds every screen to both.
const ONLY_ON_A_PHONE = ['alibi', 'arrange', 'chat', 'join', 'play', 'rooms', 'smoke']
const ONLY_ON_A_COMPUTER = ['blind', 'cards', 'choice', 'legendaries', 'over', 'table', 'target']
const files = (names: string[]) => names.map((name) => `**/${name}.spec.ts`)

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  forbidOnly: !!process.env.CI,
  // Each worker starts a server and a database of its own (e2e/support.ts).
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: { browserName: 'chromium', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'phone',
      testIgnore: files(ONLY_ON_A_COMPUTER),
      grepInvert: /on a computer/,
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'desktop',
      testIgnore: files(ONLY_ON_A_PHONE),
      // One whole game against kitties is enough.
      grepInvert: /on a phone|a game against three kitties/,
      use: { viewport: { width: 1280, height: 800 } },
    },
    // Safari's engine, which every browser on an iPhone uses, lays some of a card out its own way.
    {
      name: 'iphone',
      testMatch: 'cards.spec.ts',
      use: {
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
})
