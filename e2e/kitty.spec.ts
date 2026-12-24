import { expect, test } from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import { PHONE_SIZES, audit } from './layout.ts'
import { guard, resetRoom, rigGame, runKitties, screenshot } from './support.ts'

// One person against three kitties, in both looks, from the lobby to the result.
let unexpected: string[] = []

const SOON = { timeout: 15_000 }
const CLICK = { timeout: 2_000 }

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

// Does whatever the table asks of you next, if anything. The table can move on between the look
// and the press, so a press that finds its control gone is not a failure.
async function takePart(page: Page, touch: boolean): Promise<string | null> {
  const press = async (selector: string, nth = 0) => {
    const found = page.locator(selector).nth(nth)
    if (!(await found.isVisible())) return false
    return found.click(CLICK).then(
      () => true,
      () => false,
    )
  }
  const panel = '.choice-panel[data-mine]'
  if (await page.locator(panel).isVisible()) {
    if (await press(`${panel} .choice-rarities button:enabled`)) return 'rarity'
    const confirm = `${panel} .choice-actions button:enabled`
    const rows = await page.locator(`${panel} .blind-row`).count()
    for (let n = 0; n < 6 && !(await page.locator(confirm).isVisible()); n++) {
      if (rows === 0) await press(`${panel} .choice-cards button.card`, n)
      for (let row = 1; row <= rows; row++) {
        await press(`${panel} .blind-rows > :nth-child(${row}) button.card`, n)
      }
    }
    return (await press(confirm)) ? 'pick' : null
  }
  for (const target of [
    '.play-prompt [data-target-id]:enabled',
    '.seat-target:enabled',
    '.play-prompt .button-primary:enabled',
  ]) {
    if (await press(target)) return 'target'
  }
  if ((await page.locator('.play-waiting[data-your-turn]').count()) === 0) return null
  const card = '.player-hand button.card:not([data-effect="double"])'
  const played = (await page.locator(card).count()) > 0 ? card : '.player-hand button.card'
  const already = (await page.locator(played).last().getAttribute('aria-pressed')) === 'true'
  const last = (await page.locator(played).count()) - 1
  if (last < 0) return null
  if (!(await press(played, last))) return null
  if (touch && !already) await press(played, last)
  // A card enlarged under the pointer would cover the question it asks.
  if (!touch) await page.mouse.move(2, 2)
  return 'play'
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
    const parts = new Set<string>()
    let shot = false
    const until = Date.now() + 200_000
    while (Date.now() < until && !(await over.isVisible())) {
      const part = await takePart(page, touch)
      if (part) parts.add(part)
      else await runKitties(request)
      if (part === 'play' && !shot) {
        shot = true
        await screenshot(page, testInfo, `kitty-${look}-game`)
      }
      await page.waitForTimeout(150)
    }
    await expect(over).toHaveText(/ won the game\.$|tie/i)
    expect(parts).toContain('play')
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
