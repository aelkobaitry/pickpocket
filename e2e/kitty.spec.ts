import { expect, test } from '@playwright/test'
import type { APIRequestContext, Page, TestInfo } from '@playwright/test'
import { PHONE_SIZES, audit } from './layout.ts'
import { guard, resetRoom, rigGame, runKitties, screenshot } from './support.ts'

// One person against three kitties, in both looks, from the lobby to the result.
let unexpected: string[] = []

const SOON = { timeout: 15_000 }
// A click otherwise waits for the whole test's timeout, and then the report can't say which one.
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

async function joinAsHost(page: Page, path: string): Promise<void> {
  await page.goto(path)
  const box = page.getByRole('textbox', { name: 'Your nickname' })
  await box.fill('Host')
  await box.press('Enter')
  await expect(page.getByText('You’re seated as Host.')).toBeAttached(SOON)
}

const kittyNames = (page: Page) =>
  page
    .getByRole('button', { name: /^Remove / })
    .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')!.replace('Remove ', '')))

async function addKitties(page: Page, count: number): Promise<void> {
  const remove = page.getByRole('button', { name: /^Remove / })
  for (let i = 1; i <= count; i++) {
    await page.getByRole('button', { name: 'Add kitty' }).click(SOON)
    await expect(remove).toHaveCount(i, SOON)
  }
}

type Ask = 'over' | 'rarity' | 'pick' | 'play'

// What the table asks of you now, once it takes a press: a sent answer locks it until the next view.
async function askOf(page: Page): Promise<Ask | null> {
  const shows = async (selector: string) => (await page.locator(selector).count()) > 0
  if (await shows('#over-heading')) return 'over'
  if (await shows('.choice-rarities button:enabled')) return 'rarity'
  if (
    await shows('.choice-panel[data-mine] :is(.choice-cards, .blind-cards) button.card:enabled')
  ) {
    return 'pick'
  }
  return (await shows('.play-waiting[data-your-turn] .play-hint')) ? 'play' : null
}

// The kitties play on until the table asks something of you. The limit is for one move, however many
// they make, so a long round on a slow machine never runs into it.
async function nextAsk(page: Page, request: APIRequestContext): Promise<Ask> {
  for (;;) {
    const version = await runKitties(request)
    let ask: Ask | null = null
    await expect
      .poll(
        async () => {
          ask = await askOf(page)
          return ask !== null || (await runKitties(request)) !== version
        },
        { timeout: 30_000, intervals: [50] },
      )
      .toBe(true)
    if (ask !== null) return ask
  }
}

async function pickFirst(page: Page): Promise<void> {
  const panel = page.locator('.choice-panel[data-mine]')
  const trays = panel.locator('.choice-cards, .blind-cards')
  const confirm = panel.locator('.choice-actions button')
  for (let tray = 0; tray < (await trays.count()); tray++) {
    const cards = trays.nth(tray).locator('button.card')
    const label = panel.locator('.blind-row-label, .choice-count').nth(tray)
    const wanted = Number(/(?:pick | of )(\d+)/.exec((await label.textContent()) ?? '')![1])
    for (let n = 0; n < wanted; n++) await cards.nth(n).click(CLICK)
  }
  await confirm.click(CLICK)
}

async function playLast(page: Page, touch: boolean): Promise<void> {
  const hand = page.locator('.player-hand button.card')
  const held = await hand.count()
  // A Dual Wield would ask for a partner, so it goes last of all.
  const plain = page.locator('.player-hand button.card:not([data-effect="double"])')
  const card = ((await plain.count()) > 0 ? plain : hand).last()
  if (touch) {
    if ((await card.getAttribute('aria-pressed')) !== 'true') await card.tap(CLICK)
    await expect(card).toHaveAttribute('aria-pressed', 'true')
    await card.tap(CLICK)
  } else {
    await card.click(CLICK)
    // A card enlarged under the pointer would cover the question it asks.
    await page.mouse.move(2, 2)
  }
  const question = page.locator('.play-prompt')
  await expect(question.or(page.locator('.window-panel')).first()).toBeVisible(SOON)
  if (await question.isVisible()) {
    const target = page.locator('.play-prompt [data-target-id], .seat-target')
    const button = (await target.count()) > 0 ? target : question.locator('.button-primary')
    await button.first().click(CLICK)
  }
  await expect(hand).toHaveCount(held - 1, SOON)
}

async function lobbyFits(page: Page, testInfo: TestInfo, look: string): Promise<string[]> {
  const problems: string[] = []
  const usual = page.viewportSize()!
  const sizes = testInfo.project.use.isMobile
    ? PHONE_SIZES
    : [
        { name: 'laptop 1024x600', width: 1024, height: 600 },
        { name: 'desktop 1280x800', width: 1280, height: 800 },
      ]
  for (const size of sizes) {
    await page.setViewportSize(size)
    const parts = ['h1', '.button', '.lobby-seats li', '.kitty-remove']
    problems.push(
      ...(await audit(page, size, {
        required: parts,
        counts: { '.kitty-remove': 5 },
        inView: parts,
        apart: look === 'v2' ? ['h1', '.button', '.lobby-seats li'] : ['.lobby-seats li'],
        pageScrolls: true,
        touch: !!testInfo.project.use.isMobile,
      })),
    )
    for (const remove of await page.locator('.kitty-remove').all()) {
      await remove.click({ ...CLICK, trial: true })
    }
    await screenshot(page, testInfo, `kitty-${look}-lobby-${size.width}x${size.height}`)
  }
  await page.setViewportSize(usual)
  return problems
}

for (const [look, path] of [
  ['v1', '/'],
  ['v2', '/?ui=v2'],
]) {
  test(`${look}: the host fills the table with kitties, then sends some away`, async ({
    page,
  }, testInfo) => {
    await joinAsHost(page, path)
    await addKitties(page, 5)
    await expect(page.getByRole('button', { name: 'Add kitty' })).toBeDisabled()
    const names = await kittyNames(page)
    expect(new Set(names).size).toBe(5)
    for (const name of names) {
      expect(['Yoda', 'Patchie', 'Skye', 'Tumble', 'Cleo', 'Leia']).toContain(name)
    }
    expect(await lobbyFits(page, testInfo, look)).toEqual([])

    await page.getByRole('button', { name: `Remove ${names[2]}` }).click(SOON)
    await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(4, SOON)
    expect(await kittyNames(page)).toEqual(names.filter((_, i) => i !== 2))
    await expect(page.getByRole('button', { name: 'Add kitty' })).toBeEnabled(SOON)

    // The kitties go with the last person, so the next one finds an empty table.
    await page.getByRole('button', { name: 'Leave' }).click(SOON)
    await joinAsHost(page, path)
    await expect(page.getByRole('button', { name: 'Start the game' })).toBeDisabled()
    await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(0)
  })

  test(`${look}: a game against three kitties runs to its end`, async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(240_000)
    const touch = !!testInfo.project.use.hasTouch
    await joinAsHost(page, path)
    await addKitties(page, 3)
    const names = await kittyNames(page)
    await page.getByRole('button', { name: 'Start the game' }).click(SOON)
    await expect(page.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
    // The real timings are in the engine's tests; short ones here have the browser ask sooner.
    await rigGame(request, { emptyDraw: true, windowMs: 800, kittyMs: 400 })

    const over = page.locator('#over-heading')
    let plays = 0
    for (
      let ask = await nextAsk(page, request);
      ask !== 'over';
      ask = await nextAsk(page, request)
    ) {
      if (ask === 'rarity') await page.locator('.choice-rarities button').first().click(CLICK)
      else if (ask === 'pick') await pickFirst(page)
      else {
        await playLast(page, touch)
        if (plays++ === 0) await screenshot(page, testInfo, `kitty-${look}-game`)
      }
    }
    await expect(over).toHaveText(/ won the game\.$|tie/i)
    expect(plays).toBeGreaterThan(0)
    const order = page.getByRole('list', { name: 'Finishing order' })
    for (const name of names) await expect(order).toContainText(name)
    // Only a kitty the server took for a person who walked off would have run out of time.
    for (const name of names) {
      await expect(page.getByRole('log')).not.toContainText(
        new RegExp(`${name} played [^.]*when time ran out`),
      )
    }
    await expect(page.getByRole('button', { name: 'Play again' })).toBeEnabled()
    await screenshot(page, testInfo, `kitty-${look}-over`)
  })
}
