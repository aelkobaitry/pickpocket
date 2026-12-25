import { expect, test } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { previewView } from '../src/preview/previewGame.ts'
import type { Size } from './layout.ts'
import {
  DESKTOP_SIZES,
  MOTION_LOOP_MS,
  PHONE_SIZES,
  audit,
  cardArt,
  circle,
  facesFit,
  FORCE_FIELD_TABLES,
  forceFields,
  frameByFrame,
  frontCards,
  motionClear,
  phoneLayout,
  readyCards,
  seatMarks,
  settled,
  tableChecks,
  tableShape,
} from './layout.ts'
import { guard, newContextLike, resetRoom, rigGame, runOut, screenshot } from './support.ts'

// The v2 look, behind ?ui=v2. Every other spec runs without the flag, on the current look.
let unexpected: string[] = []

const SOON = { timeout: 15_000 }
// A click otherwise waits for the whole test's timeout, and then the report can't say which one.
const CLICK = { timeout: 15_000 }
const GLOW = '158, 92, 255'

test.beforeEach(({ page }) => {
  unexpected = []
  guard(page, unexpected)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

// A laptop's short windows as well as the usual sizes.
const COMPUTERS: Size[] = [
  ...DESKTOP_SIZES,
  { name: 'laptop 1024x600', width: 1024, height: 600 },
  { name: 'laptop 1280x620', width: 1280, height: 620 },
  { name: 'laptop 1366x650', width: 1366, height: 650 },
  { name: 'laptop 1536x730', width: 1536, height: 730 },
]

const PREVIEWS = [
  '2',
  '3',
  '4',
  '5',
  '6',
  'huge',
  'watch',
  'window',
  'counter',
  'target',
  'combo',
  'pair',
  'marks',
  'choice',
  'discard',
  'rarity',
  'more',
  'shield',
  'shield-3',
  'shield-5',
  'blind',
  'blind-explosion',
  'your-turn',
  'over',
  'over-host',
]
const READY: Partial<Record<string, number>> = { window: 1, counter: 2 }

async function checkTable(page: Page, mode: string, size: Size, touch: boolean): Promise<string[]> {
  const game = previewView(mode)!
  const seats = game.seats.length - (game.you === null ? 0 : 1)
  const phone = phoneLayout(size)
  const front = phone ? 0 : game.seats.reduce((sum, seat) => sum + seat.inFront.length, 0)
  const checks = tableChecks(seats, touch, front)
  const problems = await audit(page, size, {
    ...checks,
    apart: [...checks.apart, '.play-status', '.event-log'],
  })
  if (phone) problems.push(...(await tableShape(page, size)))
  else problems.push(...(await circle(page, size)))
  problems.push(...(await frontCards(page, size)))
  problems.push(
    ...(await seatMarks(page, size, {
      turn: game.phase.kind !== 'over' && game.seats.some((s) => s.id === game.turn.seat),
      shielded: game.seats.filter((seat) => seat.shielded).length,
      glow: GLOW,
    })),
  )
  problems.push(...(await readyCards(page, size, READY[mode] ?? 0, { glow: GLOW })))
  problems.push(...(await cardArt(page, size)))
  problems.push(...(await facesFit(page, size)))
  return problems
}

for (const mode of PREVIEWS) {
  test(`v2 preview ${mode} fits`, async ({ page, isMobile }, testInfo) => {
    const problems: string[] = []
    for (const size of isMobile ? PHONE_SIZES : COMPUTERS) {
      await page.setViewportSize(size)
      await page.goto(`/?preview=${mode}&ui=v2`)
      await expect(page.locator('.table-frame')).toBeVisible()
      problems.push(...(await checkTable(page, mode, size, !!isMobile)))
      // Nothing lies over a player you can pick.
      for (const seat of await page.locator('.seat-target').all()) {
        await seat.click({ ...CLICK, trial: true })
      }
      await screenshot(page, testInfo, `v2-${mode}-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })
}

test('v2 keeps a question and the log in view on a computer', async ({ page, isMobile }) => {
  test.skip(!!isMobile, 'the enlarged card follows a mouse')
  test.setTimeout(180_000)
  const problems: string[] = []
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!
  for (const size of COMPUTERS) {
    await page.setViewportSize(size)
    for (const mode of ['window', 'counter', 'pair', 'target']) {
      await page.goto(`/?preview=${mode}&ui=v2`)
      const panel = mode === 'pair' || mode === 'target' ? '.play-prompt' : '.window-panel'
      await expect(page.locator(panel)).toBeVisible()
      await settled(page)
      const ask = await box(panel)
      const hand = await box('.player-hand .hand')
      let raised = 0
      // Across the hand by position, since the cards slide apart under the pointer.
      for (const share of [0.3, 0.4, 0.5, 0.6, 0.7]) {
        await page.mouse.move(hand.x + hand.width * share, hand.y + hand.height * 0.6)
        const covered = await page.evaluate(async (from) => {
          const hand = document.querySelector('.player-hand .hand')!
          const hovered = () => hand.querySelector('button.card:hover')
          // Until the same card has stayed under the pointer, at rest, for three frames.
          let card = hovered()
          for (let calm = 0; calm < 3;) {
            await new Promise(requestAnimationFrame)
            const still = hand.getAnimations({ subtree: true }).length === 0
            calm = still && hovered() === card ? calm + 1 : 0
            card = hovered()
          }
          if (!card) return null
          const lifted = card.getBoundingClientRect()
          return [...document.querySelectorAll(`${from} button`)]
            .map((button) => ({ name: button.textContent, box: button.getBoundingClientRect() }))
            .filter(({ box: b }) => lifted.left < b.right && lifted.right > b.left)
            .filter(({ box: b }) => lifted.top < b.bottom)
            .map(({ name }) => name)
        }, panel)
        if (covered === null) continue
        raised++
        for (const name of covered) problems.push(`${size.name}: a raised card covers ${name}`)
        if (mode === 'target') continue
        const large = await box('.hand-detail > .card')
        if (large.x + large.width > ask.x) problems.push(`${size.name}: a card covers the ${mode}`)
        if (large.x < 0 || large.y < 0) problems.push(`${size.name}: the ${mode} card is cut off`)
      }
      if (raised < 2)
        problems.push(`${size.name}: the pointer raised ${raised} cards of the ${mode}`)
    }
    await page.goto('/?preview=6&ui=v2')
    await page.getByRole('button', { name: 'More' }).click()
    const checks = tableChecks(5, false, 0)
    const apart = [...checks.apart, '.play-status', '.event-log']
    problems.push(...(await audit(page, size, { ...checks, counts: { '.seat': 5 }, apart })))
  }
  expect(problems).toEqual([])
})

test('v2 cards fly over the table without covering anything', async ({ page, isMobile }) => {
  test.setTimeout(90_000)
  const problems: string[] = []
  for (const size of isMobile ? PHONE_SIZES.slice(1) : DESKTOP_SIZES.slice(2, 3)) {
    await page.setViewportSize(size)
    await frameByFrame(page, '/?preview=motion&ui=v2', MOTION_LOOP_MS, async () => {
      problems.push(...(await audit(page, size, tableChecks(3, false, 0), { moving: true })))
      problems.push(...(await motionClear(page, size)))
    })
  }
  expect([...new Set(problems)]).toEqual([])
})

test('v2 a Giant Shield puts a force field round its player', async ({
  page,
  isMobile,
}, testInfo) => {
  test.setTimeout(180_000)
  const problems: string[] = []
  for (const size of isMobile ? PHONE_SIZES : DESKTOP_SIZES.slice(1, 3)) {
    const shot = (seat: string) =>
      screenshot(page, testInfo, `v2-force-field-${seat}-${size.width}x${size.height}`)
    problems.push(...(await forceFields(page, '/?preview=force-field&ui=v2', size, {}, shot)))
    for (const table of FORCE_FIELD_TABLES) {
      const crowd = () =>
        screenshot(page, testInfo, `v2-${table.mode}-${size.width}x${size.height}`)
      const url = `/?preview=${table.mode}&ui=v2`
      const found = await forceFields(page, url, size, table, crowd)
      problems.push(...found.map((problem) => `${table.mode}, ${problem}`))
    }
  }
  expect(problems).toEqual([])
})

test('v2 faces fit at every size', async ({ page, isMobile }, testInfo) => {
  const problems: string[] = []
  for (const size of isMobile ? PHONE_SIZES : DESKTOP_SIZES.slice(2, 3)) {
    await page.setViewportSize(size)
    await page.goto('/?preview=cards&ui=v2')
    await expect(page.locator('.preview-cards')).toBeVisible()
    problems.push(...(await cardArt(page, size)))
    problems.push(...(await facesFit(page, size)))
    await screenshot(page, testInfo, `v2-cards-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

test('v2 join screen and lobby fit', async ({ page, isMobile, request }, testInfo) => {
  await resetRoom(request)
  const problems: string[] = []
  for (const size of isMobile ? PHONE_SIZES : COMPUTERS) {
    await page.setViewportSize(size)
    await page.goto('/?ui=v2')
    await expect(page.getByRole('button', { name: 'Take a seat' })).toBeVisible()
    const parts = ['h1', '.button', 'input']
    const checks = { apart: [...parts], pageScrolls: true, touch: !!isMobile }
    problems.push(...(await audit(page, size, { ...checks, required: parts, inView: parts })))
    await screenshot(page, testInfo, `v2-join-${size.width}x${size.height}`)

    await page.goto('/?preview=lobby&ui=v2')
    await expect(page.getByRole('heading', { name: '4 of 6 are here' })).toBeVisible()
    const lobby = ['h1', '.button', '.lobby-seats li', '.lobby-fan']
    problems.push(
      ...(await audit(page, size, {
        ...checks,
        required: lobby,
        inView: lobby,
        apart: ['h1', '.button', '.lobby-seats li'],
      })),
    )
    await screenshot(page, testInfo, `v2-lobby-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

test('without the flag nothing of v2 loads', async ({ page, request }) => {
  await resetRoom(request)
  const files: string[] = []
  page.on('request', (r) => files.push(new URL(r.url()).pathname))
  for (const path of ['/', '/?ui=v1', '/?preview=6']) {
    await page.goto(path)
    await expect(page.locator('main, .table-frame').first()).toBeVisible()
    await expect(page.locator('html')).not.toHaveAttribute('data-ui', /.*/)
    await expect(page.locator('.join-fan, .status-title')).toHaveCount(0)
  }
  expect(files.filter((file) => /almendra|alegreya|styles-/.test(file))).toEqual([])
})

test('someone on v2 and someone without it play in the same game', async ({
  page,
  browser,
  baseURL,
  request,
}, testInfo) => {
  test.setTimeout(120_000)
  await resetRoom(request)
  const touch = !!testInfo.project.use.hasTouch
  const names = ['New', 'Old', 'Third'].map((name) => `${name} ${testInfo.project.name}`)
  const contexts: BrowserContext[] = []
  const players: Page[] = [page]
  try {
    for (let i = 1; i < 3; i++) {
      const context = await newContextLike(browser, page, testInfo, baseURL!)
      contexts.push(context)
      const other = await context.newPage()
      guard(other, unexpected)
      players.push(other)
    }
    for (const [i, player] of players.entries()) {
      await player.goto('/?ui=v2')
      const box = player.getByRole('textbox', { name: 'Your nickname' })
      await box.fill(names[i])
      await box.press('Enter')
      await expect(player.getByText(`You’re seated as ${names[i]}.`)).toBeVisible()
    }
    // The flag is part of the address, so it lasts through joining and a reload.
    await page.reload()
    await expect(page.getByRole('heading', { name: '3 of 6 are here' })).toBeVisible(SOON)
    await expect(page.locator('html')).toHaveAttribute('data-ui', 'v2')
    await screenshot(page, testInfo, 'v2-game-lobby')

    await page.getByRole('button', { name: 'Start the game' }).click(CLICK)
    let turn = -1
    for (const [i, player] of players.entries()) {
      await expect(player.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
      if ((await player.locator('.your-seat').getAttribute('data-turn')) !== null) turn = i
    }
    expect(turn).toBeGreaterThanOrEqual(0)
    const [mover, old] = [players[turn], players[(turn + 1) % 3]]
    const [moverName, oldName] = [names[turn], names[(turn + 1) % 3]]
    // Opened without the flag, the same seat shows the current look.
    await old.goto('/')
    await expect(old.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
    await expect(old.locator('html')).not.toHaveAttribute('data-ui', /.*/)
    await expect(old.locator('.table-turn')).toContainText(`${moverName}’s turn`)

    await expect(mover.locator('.status-title')).toHaveText('Your turn', SOON)
    // Mid-hand, right under the question it asks, so it rises towards the Cancel button.
    const shields = (n: number) => Array.from({ length: n }, () => 'shield')
    await rigGame(request, {
      deal: [{ nickname: moverName, effects: [...shields(3), 'take-random', ...shields(4)] }],
    })
    const dealt = mover.locator('.player-hand button.card')
    await expect(dealt.and(mover.locator('[data-effect="shield"]'))).toHaveCount(7, SOON)
    const burgle = dealt.and(mover.locator('[data-kind="burgle"]'))
    await expect(burgle).toHaveCount(1)
    if (touch) {
      await burgle.tap(CLICK)
      await expect(mover.locator('.hand-detail')).toBeVisible()
      await burgle.tap(CLICK)
    } else {
      await burgle.click(CLICK)
    }

    await expect(mover.locator('.status-title')).toHaveText('Burgle who?')
    // The pointer still rests on the card, whose large copy would cover the question.
    await expect(mover.locator('.hand-detail:visible')).toHaveCount(0)
    await expect(mover.locator('.seat[data-aim="yes"]')).toHaveCount(2)
    await screenshot(mover, testInfo, 'v2-game-target')
    await mover.getByRole('button', { name: 'Cancel' }).click(CLICK)
    await expect(mover.locator('.seat-target')).toHaveCount(0)

    if (touch) await burgle.tap(CLICK)
    await (touch ? burgle.tap(CLICK) : burgle.click(CLICK))
    await mover.getByRole('button', { name: new RegExp(`^${oldName}, `) }).click(CLICK)
    await expect(mover.locator('.window-panel')).toBeVisible(SOON)
    await expect(old.locator('.window-panel')).toContainText(`${moverName} played Burgle`, SOON)
    await expect(old.locator('.table-turn')).toContainText(`${moverName}’s turn`)
    await screenshot(mover, testInfo, 'v2-game-window')
    await screenshot(old, testInfo, 'v2-game-window-old')
    await runOut(request, 'window')

    const pick = mover.locator('.choice-panel[data-mine]')
    await expect(pick).toBeVisible(SOON)
    await pick.locator('.blind-cards button.card').nth(0).click(CLICK)
    await pick.locator('.blind-cards button.card').nth(2).click(CLICK)
    await screenshot(mover, testInfo, 'v2-game-pick')
    await pick.getByRole('button', { name: 'Confirm' }).click(CLICK)
    await expect(pick).toHaveCount(0, SOON)
    await expect(old.getByRole('log')).toContainText(`${moverName} took 2 cards from you`, SOON)
  } finally {
    for (const context of contexts) await context.close()
    await resetRoom(request)
  }
})
