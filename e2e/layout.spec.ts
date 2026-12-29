import { expect, test } from '@playwright/test'
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test'
import { previewView } from '../src/preview/previewGame.ts'
import { STANDARD_DECK } from '../src/rules/standardDeck.ts'
import type { Size } from './layout.ts'
import {
  COMPUTER_SIZES,
  DEAL_LOOP_MS,
  DESKTOP_SIZES,
  FORCE_FIELD_LOOP_MS,
  FORCE_FIELD_TABLES,
  MOTION_LOOP_MS,
  PHONE_SIZES,
  audit,
  cardArt,
  catsByNames,
  circle,
  discardViewerChecks,
  facesFit,
  flightText,
  lostCards,
  forceFields,
  frameByFrame,
  frontCards,
  chatClear,
  motionClear,
  phoneLayout,
  readyCards,
  rulesDialogChecks,
  rulesFit,
  seatMarks,
  settled,
  statusUnderPiles,
  tableChecks,
  tableShape,
} from './layout.ts'
import {
  enter,
  guard,
  handDragPoints,
  handOrder,
  mouseDrag,
  newContextLike,
  resetRoom,
  screenshot,
  touchDrag,
} from './support.ts'

let unexpected: string[] = []

// Other browsers' changes arrive on the heartbeat (every 5 s) or the poll, since tests run without Realtime.
const SOON = { timeout: 15_000 }
// A click otherwise waits for the whole test's timeout, and then the report can't say which one.
const CLICK = { timeout: 15_000 }

test.beforeEach(({ page }) => {
  unexpected = []
  guard(page, unexpected)
})

test.afterEach(() => {
  expect(unexpected).toEqual([])
})

const PREVIEWS = [
  '2',
  '3',
  '4',
  '5',
  '6',
  'hand',
  'huge',
  'watch',
  'window',
  'counter',
  'pair',
  'target',
  'combo',
  'kitties',
  'kitties-target',
  'marks',
  'chat',
  'choice',
  'give',
  'discard',
  'rarity',
  'more',
  'retreat',
  'shield',
  'shield-2',
  'shield-3',
  'shield-4',
  'shield-5',
  'pick-wait',
  'blind',
  'blind-explosion',
  'blind-wait',
  'loot-again',
  'your-turn',
  'over',
  'over-tie',
  'over-host',
  'over-watch',
]

// You sit at the bottom without a seat of your own; someone watching sees every seat.
function seatsIn(mode: string): number {
  const game = previewView(mode)
  if (!game) throw new Error(`preview ${mode} has no table`)
  return game.seats.length - (game.you === null ? 0 : 1)
}

// A phone leaves the cards in front of seats out: they are too small to read there.
function inFrontOf(mode: string, size: Size): number {
  if (phoneLayout(size)) return 0
  return previewView(mode)?.seats.reduce((sum, seat) => sum + seat.inFront.length, 0) ?? 0
}

// One coin while it is somebody's turn, and a badge under each shielded name, yours included.
function marksOf(mode: string) {
  const game = previewView(mode)
  return {
    turn: !!game && game.phase.kind !== 'over' && game.seats.some((s) => s.id === game.turn.seat),
    shielded: game?.seats.filter((seat) => seat.shielded).length ?? 0,
  }
}

// Everyone but you is a kitty in these.
const kittiesIn = (mode: string) => (mode.startsWith('kitties') ? seatsIn(mode) : 0)

// The window previews hold a Decoy Trap, and the Counterattack one a Counterattack too.
const READY: Partial<Record<string, number>> = { window: 1, counter: 2 }

// The open chat stays on the screen, shows its newest line, takes a message, and leaves the table
// where it was.
async function openChat(page: Page, size: Size, testInfo: TestInfo): Promise<string[]> {
  await page.goto('/previews/window')
  const button = page.getByRole('button', { name: 'Chat', exact: true })
  const field = page.getByRole('textbox', { name: 'Message the table' })
  await expect(button).toBeVisible()
  await settled(page)
  const boxes = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.pile, .seat, .play-status, .hand, .your-seat')]
        .map((el) => el.getBoundingClientRect())
        .map(({ x, y, width, height }) => [x, y, width, height].map(Math.round).join()),
    )
  const before = await boxes()
  // Closed, it lets every press but the button's through.
  const free = await page.evaluate(() => {
    const at = document.querySelector('.chat-scroll')!.getBoundingClientRect()
    const under = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
    return !under?.closest('.chat')
  })
  const problems = free ? [] : ['the closed chat takes a press meant for the table']
  await button.click(CLICK)
  await expect(field).toBeVisible()
  await settled(page)
  if ((await boxes()).join() !== before.join()) problems.push('the open chat moves the table')
  const { x, y, width, height } = (await page.locator('.chat').boundingBox())!
  if (x < 0 || y < 0 || x + width > size.width || y + height > size.height) {
    problems.push('the open chat runs off the screen')
  }
  const newest = page.locator('.chat-lines > li').last()
  await expect(newest).toBeInViewport()
  await expect(newest).toHaveCSS('opacity', '1')
  // As wide as a message gets, and nothing in it to break the line at.
  await field.fill('W'.repeat(200))
  await field.press('Enter')
  await expect(newest).toHaveText(`You: ${'W'.repeat(200)}`)
  // On a phone's side it is taller than the list.
  await expect(newest).toBeInViewport()
  const wide = await page.locator('.chat-scroll').evaluate((el) => el.scrollWidth > el.clientWidth)
  if (wide) problems.push('the open chat scrolls sideways')
  await screenshot(page, testInfo, `chat-open-${size.width}x${size.height}`)
  await page.locator('.chat-scroll').evaluate((el) => (el.scrollTop = -9999))
  await page.locator('.table-header').click(CLICK)
  await expect(button).toBeVisible()
  // What closes is a picture of the box, and goes.
  await expect(page.locator('.chat')).toHaveCount(1)
  await expect(newest).toBeInViewport()
  await expect(page.locator('.chat-scroll')).toHaveJSProperty('scrollTop', 0)
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// The lowest point where a card in a fan shows, so the one a pointer finds under its neighbours.
async function footOf(card: Locator): Promise<{ x: number; y: number }> {
  const foot = await card.evaluate((el) => {
    const box = el.getBoundingClientRect()
    for (let y = box.bottom - 2; y > box.top; y--) {
      for (let x = box.left + 2; x < box.right; x += 2) {
        if (document.elementFromPoint(x, y)?.closest('.card') === el) return { x, y }
      }
    }
    return null
  })
  if (!foot) throw new Error('the card shows nowhere')
  return foot
}

// Everything a table state is held to at one size.
async function checkTable(page: Page, mode: string, size: Size, touch: boolean): Promise<string[]> {
  const checks = tableChecks(seatsIn(mode), touch, inFrontOf(mode, size))
  const apart = [...checks.apart, '.play-status']
  const problems = await audit(page, size, { ...checks, apart })
  problems.push(...(await chatClear(page, size)))
  if (phoneLayout(size)) {
    problems.push(...(await tableShape(page, size)))
  } else {
    problems.push(...(await circle(page, size)))
    problems.push(...(await statusUnderPiles(page, size)))
  }
  problems.push(...(await frontCards(page, size)))
  problems.push(...(await seatMarks(page, size, marksOf(mode))))
  problems.push(...(await catsByNames(page, size, kittiesIn(mode))))
  problems.push(...(await readyCards(page, size, READY[mode] ?? 0)))
  problems.push(...(await cardArt(page, size)))
  problems.push(...(await facesFit(page, size)))
  // Nothing lies over a player you can pick.
  for (const seat of await page.locator('.seat-target').all()) {
    await seat.click({ ...CLICK, trial: true })
  }
  return problems
}

// The motion preview loops a short game; through one whole loop, flying cards never scroll the
// page or cover anything that takes a press, and the table keeps to its layout under them.
async function watchMotion(page: Page, sizes: Size[], touch: boolean, testInfo: TestInfo) {
  const problems: string[] = []
  for (const size of sizes) {
    await page.setViewportSize(size)
    let flying = 0
    await frameByFrame(page, '/previews/motion', MOTION_LOOP_MS, async (frame) => {
      const text = await flightText(page, size)
      flying += text.flying
      problems.push(...text.problems)
      const checks = tableChecks(seatsIn('motion'), touch, 0)
      problems.push(...(await audit(page, size, checks, { moving: true })))
      problems.push(...(await motionClear(page, size)))
      if (frame === 9) {
        await screenshot(page, testInfo, `layout-motion-${size.width}x${size.height}`)
      }
    })
    if (flying === 0) problems.push(`${size.name}: no card flew in the motion preview`)
  }
  return [...new Set(problems)]
}

async function watchDeal(page: Page, sizes: Size[], testInfo: TestInfo) {
  const problems: string[] = []
  for (const size of sizes) {
    await page.setViewportSize(size)
    let most = 0
    let left = Infinity
    await frameByFrame(page, '/previews/deal-6', DEAL_LOOP_MS - 400, async (frame) => {
      left = await page.locator('.motion-card, .card-arriving').count()
      most = Math.max(most, left)
      problems.push(...(await motionClear(page, size)))
      if (frame === 5) await screenshot(page, testInfo, `layout-deal-${size.width}x${size.height}`)
    })
    if (most < 42) problems.push(`${size.name}: only ${most} cards were dealt`)
    if (left > 0) problems.push(`${size.name}: ${left} cards never landed`)
  }
  return [...new Set(problems)]
}

async function watchLostCards(page: Page, sizes: Size[], testInfo: TestInfo) {
  const problems: string[] = []
  for (const size of sizes) {
    await page.setViewportSize(size)
    const shot = () => screenshot(page, testInfo, `layout-stolen-${size.width}x${size.height}`)
    problems.push(...(await lostCards(page, size, shot)))
  }
  return problems
}

async function watchForceFields(page: Page, sizes: Size[], testInfo: TestInfo) {
  const problems: string[] = []
  for (const size of sizes) {
    const shot = (seat: string) =>
      screenshot(page, testInfo, `layout-force-field-${seat}-${size.width}x${size.height}`)
    problems.push(...(await forceFields(page, '/previews/force-field', size, {}, shot)))
    for (const table of FORCE_FIELD_TABLES) {
      const crowd = () =>
        screenshot(page, testInfo, `layout-${table.mode}-${size.width}x${size.height}`)
      const found = await forceFields(page, `/previews/${table.mode}`, size, table, crowd)
      problems.push(...found.map((problem) => `${table.mode}, ${problem}`))
    }
  }
  return problems
}

function lobbyChecks(touch: boolean) {
  const parts = ['h1', '.button', '.lobby-seats li', '.lobby-room h2', '.room-code', '.lobby-fan']
  return { required: parts, inView: parts, apart: parts.slice(0, 5), pageScrolls: true, touch }
}

const ROW_PARTS = ['.room-group h2', '.room-row']
// Each room list with what it must show, and the part that says it has its answer.
const ROOM_LISTS: [mode: string, parts: string[], sign: string][] = [
  ['rooms', ROW_PARTS, '.room-row[data-watch] >> nth=0'],
  ['rooms-20', [...ROW_PARTS, '#rooms-full'], '#rooms-full'],
  ['rooms-empty', ['.rooms-box'], '.rooms-box h2'],
  ['rooms-down', ['.rooms-box > p'], '.rooms-box > .button'],
  ['removed', [...ROW_PARTS, '.rooms-removed'], '.room-row[data-watch] >> nth=0'],
]
// A small phone on its side, where a room's name has the least room of all.
const NARROW_SIDE = { name: 'landscape 667x375', width: 667, height: 375 }

for (const [mode, parts, sign] of ROOM_LISTS) {
  test(`preview ${mode} fits`, async ({ page, isMobile }, testInfo) => {
    const problems: string[] = []
    for (const size of isMobile ? [...PHONE_SIZES, NARROW_SIDE] : COMPUTER_SIZES) {
      await page.setViewportSize(size)
      await page.goto(`/previews/${mode}`)
      await expect(page.locator(sign)).toBeVisible()
      const all = ['h1', '.button', 'input', ...parts]
      const checks = { required: all, inView: all, apart: all, pageScrolls: true }
      // The cards are for a screen with room to spare.
      const fans = isMobile ? 0 : 1
      problems.push(
        ...(await audit(page, size, {
          ...checks,
          counts: { '.join-fan': fans },
          touch: !!isMobile,
        })),
      )
      const thin = await page
        .locator('.room-who')
        .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width < 120).length)
      if (thin > 0) problems.push(`${size.name}: ${thin} names have under 120px`)
      await screenshot(page, testInfo, `layout-${mode}-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })
}

test('asking for another nickname fits', async ({ page, isMobile }, testInfo) => {
  const problems: string[] = []
  for (const size of isMobile ? [...PHONE_SIZES, NARROW_SIDE] : DESKTOP_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/previews/rooms')
    await page.locator('.room-row').first().click()
    await expect(page.getByRole('dialog', { name: 'Pick another nickname' })).toBeVisible()
    const inside = ['.dialog', '.dialog .button', '.dialog input']
    const checks = { required: inside, inView: inside, apart: inside.slice(1), pageScrolls: true }
    problems.push(
      ...(await audit(page, size, { ...checks, touch: !!isMobile, touchIn: '.dialog' })),
    )
    await screenshot(page, testInfo, `layout-nickname-taken-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

test('entering a code fits, a wrong one too', async ({ page, isMobile }, testInfo) => {
  const problems: string[] = []
  for (const size of isMobile ? [...PHONE_SIZES, NARROW_SIDE] : DESKTOP_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/previews/rooms')
    await page.getByRole('button', { name: 'Enter code' }).click()
    await page.getByRole('textbox', { name: 'Code' }).fill('ktrwn')
    await page.getByRole('textbox', { name: 'Code' }).press('Enter')
    await expect(page.getByText(/^No open room has the code KTRWN/)).toBeVisible()
    const inside = ['.dialog', '.dialog .button', '.dialog input', '.dialog .form-error']
    const checks = { required: inside, inView: inside, apart: inside.slice(1), pageScrolls: true }
    problems.push(
      ...(await audit(page, size, { ...checks, touch: !!isMobile, touchIn: '.dialog' })),
    )
    await screenshot(page, testInfo, `layout-enter-code-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

const LINK_SCREENS: [mode: string, parts: string[]][] = [
  ['invite', ['h1', '.invite-text', 'input', '.button']],
  ['invite-watch', ['h1', '.invite-text', 'input', '.button']],
  ['invite-closed', ['h1', '.invite-closed', '.button']],
  ['move', ['.dialog > *', '.dialog .button']],
]
for (const [mode, parts] of LINK_SCREENS) {
  test(`preview ${mode} fits`, async ({ page, isMobile }, testInfo) => {
    const problems: string[] = []
    for (const size of isMobile ? [...PHONE_SIZES, NARROW_SIDE] : COMPUTER_SIZES) {
      await page.setViewportSize(size)
      await page.goto(`/previews/${mode}`)
      await expect(page.locator(parts.at(-1)!).first()).toBeVisible()
      const checks = { required: parts, inView: parts, pageScrolls: true, touch: !!isMobile }
      const apart = mode === 'move' ? ['.dialog > *'] : parts
      problems.push(
        ...(await audit(page, size, {
          ...checks,
          apart,
          touchIn: mode === 'move' ? '.dialog' : undefined,
        })),
      )
      await screenshot(page, testInfo, `layout-${mode}-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })
}

test('asking about removing a player fits', async ({ page, isMobile }, testInfo) => {
  const problems: string[] = []
  for (const size of isMobile ? [...PHONE_SIZES, NARROW_SIDE] : DESKTOP_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/previews/lobby')
    await page.getByRole('button', { name: 'Remove Magpie' }).click()
    await expect(page.getByRole('dialog', { name: 'Remove Magpie?' })).toBeVisible()
    const inside = ['.dialog', '.dialog-text', '.dialog .button']
    const checks = { required: inside, inView: inside, apart: inside.slice(1), pageScrolls: true }
    problems.push(
      ...(await audit(page, size, { ...checks, touch: !!isMobile, touchIn: '.dialog' })),
    )
    await screenshot(page, testInfo, `layout-remove-${size.width}x${size.height}`)
    // The dialog says the name four times, and it can be this wide; a short screen then scrolls it.
    await page.locator('.dialog').evaluate((dialog, name) => {
      const texts = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT)
      while (texts.nextNode()) {
        const text = texts.currentNode
        text.nodeValue = text.nodeValue!.replace('Magpie', name)
      }
    }, 'W'.repeat(16))
    problems.push(
      ...(await audit(page, size, {
        ...checks,
        inView: ['.dialog'],
        touch: !!isMobile,
        touchIn: '.dialog',
      })),
    )
    await screenshot(page, testInfo, `layout-remove-long-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

test('creating a room fits', async ({ page, isMobile }, testInfo) => {
  const problems: string[] = []
  for (const size of isMobile ? [...PHONE_SIZES, NARROW_SIDE] : DESKTOP_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/previews/rooms')
    await page.getByRole('button', { name: 'Create room' }).click()
    await expect(page.getByRole('radio', { name: 'Public' })).toBeFocused()
    const inside = ['.dialog', '.dialog .button', '.create-choice']
    const checks = { required: inside, inView: inside, apart: inside.slice(1), pageScrolls: true }
    // The whole choice takes the press, not only its dot.
    problems.push(...(await audit(page, size, { ...checks, touch: false })))
    const low = await page
      .locator('.create-choice, .dialog .button')
      .evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 44).length)
    if (low > 0) problems.push(`${size.name}: ${low} choices or buttons are under 44px high`)
    await screenshot(page, testInfo, `layout-create-room-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

for (const mode of ['lobby-private', 'lobby-guest']) {
  test(`preview ${mode} fits`, async ({ page, isMobile }, testInfo) => {
    const problems: string[] = []
    for (const size of isMobile ? PHONE_SIZES : COMPUTER_SIZES) {
      await page.setViewportSize(size)
      await page.goto(`/previews/${mode}`)
      await expect(page.getByRole('heading', { name: '4 of 6 are here' })).toBeVisible()
      const checks = lobbyChecks(!!isMobile)
      // Only the host has the switch, and hidden from the list its line is the longest.
      const more = mode === 'lobby-private' ? ['.room-switch', '.room-about'] : []
      const apart = [...checks.apart, ...more.slice(0, isMobile ? 1 : 2)]
      problems.push(...(await audit(page, size, { ...checks, apart })))
      await expect(page.locator('.room-switch')).toHaveCount(more.length > 0 ? 1 : 0)
      problems.push(...(await chatClear(page, size)))
      await screenshot(page, testInfo, `layout-${mode}-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })
}

test('the lobby fits', async ({ page, isMobile }, testInfo) => {
  const problems: string[] = []
  for (const size of isMobile ? PHONE_SIZES : COMPUTER_SIZES) {
    await page.setViewportSize(size)
    await page.goto('/previews/lobby')
    await expect(page.getByRole('heading', { name: '4 of 6 are here' })).toBeVisible()
    const { apart, ...whole } = lobbyChecks(!!isMobile)
    const apartHere = [...apart, '.room-switch']
    problems.push(...(await audit(page, size, { ...whole, apart: apartHere })))
    // The table takes the space there is, and the foot only its buttons.
    const foot = await page.locator('.lobby-foot').boundingBox()
    if (foot!.height > 60) problems.push(`${size.name}: the foot is ${foot!.height}px high`)
    problems.push(...(await chatClear(page, size)))
    await page.evaluate(() => window.scrollTo(0, 0))
    await screenshot(page, testInfo, `layout-lobby-${size.width}x${size.height}`)

    await page.evaluate('navigator.clipboard.writeText = () => Promise.reject(new Error())')
    await page.getByRole('button', { name: 'Copy link' }).click()
    await expect(page.getByRole('textbox', { name: 'Link to this room' })).toBeFocused()
    const { required, ...checks } = lobbyChecks(!!isMobile)
    const link = '.room-link input'
    problems.push(
      ...(await audit(
        page,
        { ...size, name: `link ${size.name}` },
        { ...checks, required: [...required, link], apart: [...checks.apart, link] },
      )),
    )
    await screenshot(page, testInfo, `layout-lobby-link-${size.width}x${size.height}`)
  }
  expect(problems).toEqual([])
})

test.describe('on a phone', () => {
  // Touch targets only grow under a coarse pointer, which the phone project emulates.
  test.skip(({ isMobile }) => !isMobile, 'Phone layout checks run in the phone project.')

  for (const mode of PREVIEWS) {
    test(`preview ${mode} fits a phone, upright and on its side`, async ({ page }, testInfo) => {
      const problems: string[] = []
      for (const size of PHONE_SIZES) {
        await page.setViewportSize(size)
        await page.goto(`/previews/${mode}`)
        await expect(page.locator('.table-frame')).toBeVisible()
        problems.push(...(await checkTable(page, mode, size, true)))
        await screenshot(page, testInfo, `layout-${mode}-${size.width}x${size.height}`)
      }
      expect(problems).toEqual([])
    })
  }

  test('with reduced motion the cards that can answer rise and glow without sliding', async ({
    page,
  }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/counter')
      await expect(page.locator('.window-panel')).toBeVisible()
      problems.push(...(await readyCards(page, size, READY.counter!, { still: true })))
      problems.push(
        ...(await audit(
          page,
          size,
          tableChecks(seatsIn('counter'), true, inFrontOf('counter', size)),
        )),
      )
      await screenshot(page, testInfo, `layout-counter-still-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })

  test('cards fly over the table without covering anything or scrolling the page', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    // Cards in flight are hidden in the hand on purpose; the still previews check touch targets.
    expect(await watchMotion(page, PHONE_SIZES, false, testInfo)).toEqual([])
  })

  test('cards taken from you stop to be read before they go', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    expect(await watchLostCards(page, PHONE_SIZES, testInfo)).toEqual([])
  })

  test('the first cards are dealt to everyone', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    expect(await watchDeal(page, PHONE_SIZES, testInfo)).toEqual([])
  })

  test('a Giant Shield puts a force field round its player', async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    expect(await watchForceFields(page, PHONE_SIZES, testInfo)).toEqual([])
  })

  test('with reduced motion no card flies, and the turn glow holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(PHONE_SIZES[0])
    await frameByFrame(page, '/previews/motion', MOTION_LOOP_MS, async () => {
      expect(await page.locator('.motion-card').count()).toBe(0)
    })
    await page.goto('/previews/your-turn')
    await expect(page.locator('.turn-aura')).toHaveAttribute('data-on', 'true')
    await expect(page.locator('.turn-aura')).toHaveCSS('animation-name', 'none')
  })

  test('the violet light on the stones and at your hand is drawn', async ({ page }) => {
    const light = (selector: string, part?: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, part) => getComputedStyle(el, part).backgroundImage, part)
    for (const size of [PHONE_SIZES[0], DESKTOP_SIZES[0]]) {
      await page.setViewportSize(size)
      await page.goto('/previews/lobby')
      expect(await light('.stone', '::after')).toContain('gradient')
      await page.goto('/previews/your-turn')
      expect(await light('.table-frame', '::after')).toContain('gradient')
      expect(await light('.turn-aura')).toContain('gradient')
    }
  })

  test('with reduced motion the force field still shows, fading in place', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize(PHONE_SIZES[0])
    const seen: number[] = []
    await frameByFrame(page, '/previews/force-field', FORCE_FIELD_LOOP_MS, async () => {
      expect(await page.locator('.motion-card').count()).toBe(0)
      const field = page.locator('.motion-field[data-field-seat="p1"]')
      if ((await field.count()) === 0) return
      seen.push(await field.evaluate((el) => Number(getComputedStyle(el).opacity)))
      for (const part of ['.field-glow', '.field-mirror', '.field-rim']) {
        await expect(field.locator(part).first()).toHaveCSS('animation-name', 'none')
      }
      await expect(field.locator('.field-sweep').first()).toHaveCSS('display', 'none')
      await expect(field.locator('.field-strike')).toHaveCSS('display', 'none')
    })
    expect(Math.max(...seen)).toBe(1)
    expect(Math.min(...seen)).toBeLessThan(1)
  })

  test('the chat opens over the table, moving nothing, and a tap elsewhere closes it', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      problems.push(...(await openChat(page, size, testInfo)))
    }
    expect(problems).toEqual([])
  })

  test('a tapped card shows enlarged on screen', async ({ page }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/6')
      // The fourth card has the slide art, the fifth is a full-art copy.
      for (const nth of [3, 4]) {
        const card = page.locator('.hand > .card').nth(nth)
        await card.tap()
        const kind = (await card.getAttribute('data-kind'))!
        await expect(page.locator('.hand-detail')).toHaveAttribute('data-card-kind', kind)
        await expect(page.locator('.hand-detail > .card')).toBeVisible()
        problems.push(
          ...(await audit(page, size, tableChecks(seatsIn('6'), true, inFrontOf('6', size)))),
        )
        problems.push(...(await cardArt(page, size)))
        problems.push(...(await facesFit(page, size)))
        await screenshot(page, testInfo, `layout-enlarged-${nth}-${size.width}x${size.height}`)
      }
    }
    expect(problems).toEqual([])
  })

  test('a card held and dragged in the hand stays on screen and the page stays put', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/6')
      await expect(page.locator('.hand > .card')).not.toHaveCount(0)
      const before = await handOrder(page)
      const { start, end } = await handDragPoints(page, 0, [2, 3])
      const lift = await touchDrag(page, start, end, { release: false })
      await expect(page.locator('.hand')).toHaveAttribute('data-dragging', '')
      // The held card covers its neighbours, so touch targets are checked once it is down.
      problems.push(
        ...(await audit(page, size, {
          ...tableChecks(seatsIn('6'), false, inFrontOf('6', size)),
          touch: false,
        })),
      )
      await screenshot(page, testInfo, `layout-dragging-${size.width}x${size.height}`)
      await lift()
      await expect
        .poll(() => handOrder(page))
        .toEqual([before[1], before[2], before[0], ...before.slice(3)])
      await expect(page.locator('.hand-detail')).toHaveCount(0)
      await settled(page)
      const scrolled = await page.evaluate(() => [window.scrollX, window.scrollY])
      if (scrolled.some((n) => n !== 0)) problems.push(`${size.name}: page scrolled ${scrolled}`)
      const rest = await audit(page, size, tableChecks(seatsIn('6'), true, inFrontOf('6', size)))
      if (rest.length > 0) {
        const facts = await page.evaluate(() => {
          const row = document.querySelector('.hand')!
          const surface = document.querySelector('.table-surface')!.getBoundingClientRect()
          const cards = [...row.querySelectorAll<HTMLElement>(':scope > .card')].map((c) => {
            const s = getComputedStyle(c)
            const b = c.getBoundingClientRect()
            return `${c.dataset.cardId} ${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)} i=${c.style.getPropertyValue('--i')} tr=${s.transform} tl=${s.translate} rot=${s.rotate} pressed=${c.getAttribute('aria-pressed')} cls=${c.className}`
          })
          return [
            `surface ${JSON.stringify(surface)} row scrollLeft=${row.scrollLeft} attrs=${[...row.attributes].map((a) => a.name + '=' + a.value).join(' ')} active=${document.activeElement?.className}`,
            ...cards,
          ]
        })
        console.log(facts.join('\n'))
      }
      problems.push(...rest)
    }
    expect(problems).toEqual([])
  })

  test('the discard pile opens over the table, and a tapped card in it shows enlarged', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/discard-pile')
      await expect(page.locator('.discard-panel')).toBeVisible()
      const checks = discardViewerChecks(
        seatsIn('discard-pile'),
        true,
        inFrontOf('discard-pile', size),
      )
      problems.push(...(await audit(page, size, checks)))
      problems.push(...(await cardArt(page, size)))
      await screenshot(page, testInfo, `layout-discard-pile-${size.width}x${size.height}`)

      // The third card is a full-art copy.
      for (const nth of [2, 6]) {
        const card = page.locator('.discard-cards > .card').nth(nth)
        await card.tap()
        const kind = (await card.getAttribute('data-kind'))!
        const detail = page.locator('.discard-detail[data-shown]')
        await expect(detail).toHaveAttribute('data-card-kind', kind)
        problems.push(
          ...(await audit(
            page,
            { ...size, name: `${size.name} enlarged` },
            {
              ...checks,
              touch: false,
            },
          )),
        )
        problems.push(...(await facesFit(page, size)))
        await screenshot(
          page,
          testInfo,
          `layout-discard-enlarged-${nth}-${size.width}x${size.height}`,
        )
        await detail.tap()
        await expect(detail).toHaveCount(0)
      }
      await page.locator('.discard-close').tap()
      await expect(page.locator('.discard-panel')).toHaveCount(0)
      await expect(page.locator('.pile-open')).toBeFocused()
    }
    expect(problems).toEqual([])
  })

  test('the empty discard pile preview fits a phone', async ({ page }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/discard-pile-empty')
      await expect(page.locator('.discard-panel')).toContainText('The discard pile is empty.')
      problems.push(
        ...(await audit(
          page,
          size,
          discardViewerChecks(
            seatsIn('discard-pile-empty'),
            true,
            inFrontOf('discard-pile-empty', size),
          ),
        )),
      )
      await screenshot(page, testInfo, `layout-discard-pile-empty-${size.width}x${size.height}`)
      await page.locator('.discard-viewer').tap({ position: { x: 4, y: 4 } })
      await expect(page.locator('.discard-panel')).toHaveCount(0)
      await expect(page.locator('.pile-open')).toHaveAttribute('aria-disabled', 'true')
      await expect(page.locator('.pile-open')).toBeFocused()
    }
    expect(problems).toEqual([])
  })

  test('the cards preview never scrolls sideways and every face fits', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/cards')
      await expect(page.locator('.preview-cards')).toBeVisible()
      problems.push(
        ...(await audit(page, size, {
          required: [],
          inView: [],
          apart: [],
          pageScrolls: true,
          touch: true,
        })),
      )
      problems.push(...(await cardArt(page, size)))
      problems.push(...(await facesFit(page, size)))
      await screenshot(page, testInfo, `layout-cards-${size.width}x${size.height}`)
    }
    expect(problems).toEqual([])
  })

  test('how to play opens as a book over the room list, every card on some page', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    const problems: string[] = []
    for (const size of PHONE_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/how-to-play')
      await expect(page.locator('.book-viewer[data-phase="open"]')).toBeVisible()
      await expect(page.locator('.book-dialog .book')).toBeFocused()
      await expect(page.locator('.book-viewer')).toHaveAttribute('data-shape', 'single')
      problems.push(...(await audit(page, size, rulesDialogChecks(true))))
      await screenshot(page, testInfo, `layout-how-to-play-${size.width}x${size.height}`)
      await page.locator('.book-next').tap()
      await expect(page.locator('.book-count')).toContainText('2 of ')
      await page.locator('.book-back').tap()
      await expect(page.locator('.book-count')).toContainText('1 of ')
      const read = await rulesFit(page, size)
      problems.push(...read.problems)
      expect(read.kinds.sort()).toEqual(STANDARD_DECK.map(({ def }) => def.kind).sort())
      problems.push(...(await audit(page, size, rulesDialogChecks(true))))
      await screenshot(page, testInfo, `layout-how-to-play-end-${size.width}x${size.height}`)
      await page.locator('.book-close').tap()
      await expect(page.locator('.book-viewer')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'How to play' })).toBeFocused()
    }
    expect(problems).toEqual([])
  })

  async function join(page: Page, nickname: string): Promise<void> {
    await enter(page, nickname)
    await expect(page.getByText(`You’re seated as ${nickname}.`)).toBeVisible()
  }

  test('the lobby fits a phone', async ({ page, request }, testInfo) => {
    await resetRoom(request)
    try {
      await join(page, 'Layout host')
      const problems: string[] = []
      for (const size of PHONE_SIZES) {
        await page.setViewportSize(size)
        await page.reload()
        await expect(page.getByRole('heading', { name: 'Lobby' })).toBeVisible(SOON)
        problems.push(...(await audit(page, size, lobbyChecks(true))))
        await screenshot(page, testInfo, `layout-lobby-alone-${size.width}x${size.height}`)
      }
      expect(problems).toEqual([])
    } finally {
      await resetRoom(request)
    }
  })

  test('a live game fits a phone, with the leave question open too', async ({
    page,
    browser,
    baseURL,
    request,
  }, testInfo) => {
    test.setTimeout(120_000)
    await resetRoom(request)
    const contexts: BrowserContext[] = []
    async function another(): Promise<Page> {
      const context = await newContextLike(browser, page, testInfo, baseURL!)
      contexts.push(context)
      const other = await context.newPage()
      guard(other, unexpected)
      return other
    }

    try {
      const players = [page, await another(), await another()]
      for (const [i, player] of players.entries()) await join(player, `Layout ${i + 1}`)
      const start = page.getByRole('button', { name: 'Start the game' })
      await expect(start).toBeEnabled(SOON)
      await start.click()

      const watcher = await another()
      await enter(watcher, 'Layout 4')
      await expect(page.getByText('Spectators: 1')).toBeVisible(SOON)

      const table = tableChecks(players.length - 1)
      const checks = { ...table, required: [...table.required, '.table-spectators'] }
      const problems: string[] = []
      for (const size of PHONE_SIZES) {
        await page.setViewportSize(size)
        await page.reload()
        await expect(page.getByRole('group', { name: 'Your hand' })).toBeVisible(SOON)
        problems.push(...(await audit(page, size, checks)))
        problems.push(...(await tableShape(page, size)))
        await screenshot(page, testInfo, `layout-game-${size.width}x${size.height}`)

        await page.getByRole('button', { name: 'Leave', exact: true }).click()
        await expect(page.getByRole('button', { name: 'Stay' })).toBeFocused()
        problems.push(...(await audit(page, { ...size, name: `${size.name} leaving` }, table)))
        await screenshot(page, testInfo, `layout-game-leave-${size.width}x${size.height}`)
      }
      expect(problems).toEqual([])
    } finally {
      for (const context of contexts) await context.close()
      // A running game would hold the room for minutes, so the next spec gets an empty one.
      await resetRoom(request)
    }
  })
})

test.describe('on a desktop', () => {
  test.skip(({ isMobile }) => !!isMobile, 'Desktop layout checks run in the desktop project.')

  for (const mode of PREVIEWS) {
    test(`preview ${mode} fits a desktop`, async ({ page }, testInfo) => {
      const problems: string[] = []
      for (const size of COMPUTER_SIZES) {
        await page.setViewportSize(size)
        await page.goto(`/previews/${mode}`)
        await expect(page.locator('.table-frame')).toBeVisible()
        problems.push(...(await checkTable(page, mode, size, false)))
        await screenshot(page, testInfo, `layout-${mode}-${size.width}x${size.height}`)
      }
      expect(problems).toEqual([])
    })
  }

  test('cards fly over the table without covering anything or scrolling the page', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    expect(await watchMotion(page, DESKTOP_SIZES.slice(1, 3), false, testInfo)).toEqual([])
  })

  test('cards taken from you stop to be read before they go', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    expect(await watchLostCards(page, DESKTOP_SIZES.slice(1, 3), testInfo)).toEqual([])
  })

  test('the first cards are dealt to everyone', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    expect(await watchDeal(page, DESKTOP_SIZES.slice(1, 3), testInfo)).toEqual([])
  })

  test('a Giant Shield puts a force field round its player', async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    expect(await watchForceFields(page, DESKTOP_SIZES.slice(1, 3), testInfo)).toEqual([])
  })

  test('a hovered card shows enlarged, its art and rules fitting', async ({ page }, testInfo) => {
    const problems: string[] = []
    for (const size of DESKTOP_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/6')
      for (const nth of [3, 4]) {
        // The hand fans out under the pointer, so the second hover lands on the card's new place.
        const card = page.locator('.hand > .card').nth(nth)
        await card.hover()
        await settled(page)
        await card.hover()
        const kind = (await card.getAttribute('data-kind'))!
        await expect(page.locator('.hand-detail')).toHaveAttribute('data-card-kind', kind)
        await expect(page.locator('.hand-detail > .card')).toBeVisible()
        await settled(page)
        problems.push(...(await chatClear(page, size)))
        problems.push(...(await cardArt(page, size)))
        problems.push(...(await facesFit(page, size)))
        if (size.width === 1280) {
          await screenshot(page, testInfo, `layout-enlarged-${nth}-${size.width}x${size.height}`)
        }
      }
    }
    expect(problems).toEqual([])
  })

  test('a question stays in view while the pointer raises cards', async ({ page }) => {
    test.setTimeout(180_000)
    const problems: string[] = []
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!
    for (const size of COMPUTER_SIZES) {
      await page.setViewportSize(size)
      for (const mode of ['window', 'counter', 'pair', 'target']) {
        await page.goto(`/previews/${mode}`)
        const panel = mode === 'pair' || mode === 'target' ? '.play-prompt' : '.window-panel'
        await expect(page.locator(panel)).toBeVisible()
        await settled(page)
        const hand = await box('.player-hand .hand')
        let raised = 0
        // Across the hand by position, since the cards slide apart under the pointer.
        for (const share of [0.3, 0.4, 0.5, 0.6, 0.7]) {
          await page.mouse.move(hand.x + hand.width * share, hand.y + hand.height * 0.6)
          const covered = await page.evaluate(async (from) => {
            const hand = document.querySelector('.player-hand .hand')!
            const hovered = () => hand.querySelector('button.card-raised')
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
          if (large.x < 0 || large.y < 0) problems.push(`${size.name}: the ${mode} card is cut off`)
        }
        if (raised < 2)
          problems.push(`${size.name}: the pointer raised ${raised} cards of the ${mode}`)
      }
    }
    expect(problems).toEqual([])
  })

  test('the enlarged card keeps one place, whatever is asked, and leaves with the pointer', async ({
    page,
  }) => {
    test.setTimeout(180_000)
    const problems: string[] = []
    const large = page.locator('.hand-detail > .card')
    for (const size of COMPUTER_SIZES) {
      await page.setViewportSize(size)
      let first: string | undefined
      for (const mode of ['6', 'your-turn', 'window', 'counter', 'pair', 'give']) {
        await page.goto(`/previews/${mode}`)
        await expect(page.locator('.play-status').first()).toBeVisible()
        await settled(page)
        const cards = page.locator('.player-hand .hand > .card')
        const last = (await cards.count()) - 1
        const middle = await cards.first().evaluate((card) => {
          const row = card.parentElement!.getBoundingClientRect()
          return row.left + row.width / 2
        })
        // Pointed at once first, as a small hand fans out with gaps between its cards.
        const start = await footOf(cards.nth(last))
        await page.mouse.move(start.x, start.y)
        await settled(page)
        for (const i of [0, Math.floor(last / 2), last]) {
          const on = await footOf(cards.nth(i))
          await page.mouse.move(on.x, on.y)
          await expect(large, `${size.name}: ${mode}, card ${i}`).toBeVisible()
          await settled(page)
          const at = (await large.boundingBox())!
          const place = [at.x, at.y, at.width, at.height].map(Math.round).join()
          first ??= place
          // Your hand is smaller, and so lower, while you pick from another.
          if (mode !== 'give' && place !== first)
            problems.push(`${size.name}: ${mode} has it at ${place}, not ${first}`)
          if (Math.abs(at.x + at.width / 2 - middle) > 1) {
            problems.push(`${size.name}: ${mode} has it off the middle of the hand`)
          }
        }
        const button = page.locator('.play-status .button').first()
        if ((await button.count()) === 0) continue
        const to = (await button.boundingBox())!
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2)
        await expect(page.locator('.hand-detail')).toHaveCount(0)
        expect(await button.evaluate((el) => el.matches(':hover'))).toBe(true)
      }
    }
    expect(problems).toEqual([])
  })

  test('a card stays raised while the pointer is anywhere it was, its foot included', async ({
    page,
  }) => {
    const problems: string[] = []
    for (const size of [DESKTOP_SIZES[0], DESKTOP_SIZES[2]]) {
      await page.setViewportSize(size)
      await page.goto('/previews/6')
      const cards = page.locator('.hand > .card')
      const count = await cards.count()
      for (let i = 0; i < count; i++) {
        // From another card, so this one is at rest while the hand is fanned out.
        await cards.nth((i + 3) % count).hover()
        await settled(page)
        const foot = await footOf(cards.nth(i))
        for (const x of [foot.x, foot.x + 1, foot.x]) {
          await page.mouse.move(x, foot.y)
          const seen = await page.evaluate(async () => {
            const up = new Set<number>()
            for (let frame = 0; frame < 15; frame++) {
              await new Promise(requestAnimationFrame)
              const cards = [...document.querySelectorAll('.hand > .card')]
              up.add(cards.findIndex((card) => card.classList.contains('card-raised')))
            }
            return [...up]
          })
          if (seen.join() !== `${i}`) {
            problems.push(`${size.name}: pointing at the foot of card ${i} raises ${seen.join()}`)
          }
        }
      }
    }
    expect(problems).toEqual([])
  })

  test('the chat opens over the table, moving nothing, and a press elsewhere closes it', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of COMPUTER_SIZES) {
      await page.setViewportSize(size)
      problems.push(...(await openChat(page, size, testInfo)))
    }
    expect(problems).toEqual([])
  })

  test('a card dragged across the hand stays on screen and lands where the gap was', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of DESKTOP_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/6')
      const first = page.locator('.hand > .card').first()
      await first.hover()
      await settled(page)
      const before = await handOrder(page)
      const { start, end } = await handDragPoints(page, 0, [2, 3])
      const lift = await mouseDrag(page, start, end, { release: false })
      await expect(page.locator('.hand')).toHaveAttribute('data-dragging', '')
      await expect(page.locator('.hand-detail')).toHaveCount(0)
      problems.push(
        ...(await audit(page, size, tableChecks(seatsIn('6'), false, inFrontOf('6', size)))),
      )
      problems.push(...(await chatClear(page, size)))
      if (size.width === 1280) {
        await screenshot(page, testInfo, `layout-dragging-${size.width}x${size.height}`)
      }
      await lift()
      await expect
        .poll(() => handOrder(page))
        .toEqual([before[1], before[2], before[0], ...before.slice(3)])
    }
    expect(problems).toEqual([])
  })

  test('the discard pile opens over the table, a hovered card enlarged beside the others', async ({
    page,
  }, testInfo) => {
    const problems: string[] = []
    for (const size of DESKTOP_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/discard-pile')
      await expect(page.locator('.discard-panel')).toBeVisible()
      const checks = discardViewerChecks(
        seatsIn('discard-pile'),
        false,
        inFrontOf('discard-pile', size),
      )
      problems.push(...(await audit(page, size, checks)))
      for (const nth of [2, 6]) {
        const card = page.locator('.discard-cards > .card').nth(nth)
        await card.hover()
        const kind = (await card.getAttribute('data-kind'))!
        const detail = page.locator('.discard-detail[data-shown]')
        await expect(detail).toHaveAttribute('data-card-kind', kind)
        await settled(page)
        const big = (await detail.locator('.card').boundingBox())!
        const small = (await card.boundingBox())!
        const apart =
          big.x >= small.x + small.width ||
          small.x >= big.x + big.width ||
          big.y >= small.y + small.height ||
          small.y >= big.y + big.height
        if (!apart) problems.push(`${size.name}: the enlarged card covers the one pointed at`)
        problems.push(...(await audit(page, size, checks)))
        problems.push(...(await cardArt(page, size)))
        problems.push(...(await facesFit(page, size)))
        if (size.width === 1280) {
          await screenshot(
            page,
            testInfo,
            `layout-discard-enlarged-${nth}-${size.width}x${size.height}`,
          )
        }
      }
      await page.keyboard.press('Escape')
      await expect(page.locator('.discard-panel')).toHaveCount(0)

      await page.goto('/previews/discard-pile-empty')
      await expect(page.locator('.discard-panel')).toContainText('The discard pile is empty.')
      problems.push(
        ...(await audit(
          page,
          size,
          discardViewerChecks(
            seatsIn('discard-pile-empty'),
            false,
            inFrontOf('discard-pile-empty', size),
          ),
        )),
      )
      if (size.width === 1280) {
        await screenshot(page, testInfo, `layout-discard-pile-empty-${size.width}x${size.height}`)
      }
      await page.keyboard.press('Escape')
      await expect(page.locator('.discard-panel')).toHaveCount(0)
      await expect(page.locator('.pile-open')).toBeFocused()
    }
    expect(problems).toEqual([])
  })

  test('in the discard pile nothing moves under the pointer, and the large card keeps one place', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const problems: string[] = []
    const small = { name: 'small window 640x700', width: 640, height: 700 }
    for (const size of [small, ...COMPUTER_SIZES]) {
      await page.setViewportSize(size)
      await page.goto('/previews/discard-pile')
      await expect(page.locator('.discard-panel')).toBeVisible()
      await settled(page)
      const cards = page.locator('.discard-cards > .card')
      const layout = () =>
        page.evaluate(() => {
          const { x, y, width, height } = document
            .querySelector('.discard-detail > .card')!
            .getBoundingClientRect()
          const cards = [...document.querySelectorAll<HTMLElement>('.discard-cards > .card')]
          return JSON.stringify({
            large: [x, y, width, height].map(Math.round),
            cards: cards.map((card) => [card.offsetLeft, card.offsetTop, card.offsetWidth]),
          })
        })
      const before = await layout()
      const detail = page.locator('.discard-detail')
      for (let i = 0; i < (await cards.count()); i++) {
        const card = cards.nth(i)
        await card.hover()
        await expect(detail).toHaveAttribute(
          'data-card-kind',
          (await card.getAttribute('data-kind'))!,
        )
        await settled(page)
        if ((await layout()) !== before) problems.push(`${size.name}: card ${i} moves the pile`)
        const pointedAt = await card.evaluate((el) => el.matches(':hover'))
        if (!pointedAt) problems.push(`${size.name}: something covers card ${i}`)
        // A click does no more than pointing at it.
        await card.click(CLICK)
        await expect(card).toHaveAttribute('aria-pressed', 'false')
        await expect(page.locator('.discard-detail[data-picked]')).toHaveCount(0)
      }
    }
    expect(problems).toEqual([])
  })

  test('how to play opens as a two-page book, every card on some page', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000)
    const problems: string[] = []
    for (const size of DESKTOP_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/how-to-play')
      await expect(page.locator('.book-viewer[data-phase="open"]')).toBeVisible()
      await expect(page.locator('.book-viewer')).toHaveAttribute('data-shape', 'spread')
      problems.push(...(await audit(page, size, rulesDialogChecks(false))))
      if (size.width === 1280) {
        await screenshot(page, testInfo, `layout-how-to-play-${size.width}x${size.height}`)
      }
      await page.locator('.book-next').click()
      await expect(page.locator('.book-count')).toContainText('2–3 of ')
      await page.locator('.book-back').click()
      const read = await rulesFit(page, size)
      problems.push(...read.problems)
      expect(read.kinds.sort()).toEqual(STANDARD_DECK.map(({ def }) => def.kind).sort())
      if (size.width === 1280) {
        await screenshot(page, testInfo, `layout-how-to-play-end-${size.width}x${size.height}`)
      }
      await page.keyboard.press('Escape')
      await expect(page.locator('.book-viewer')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'How to play' })).toBeFocused()
    }
    expect(problems).toEqual([])
  })

  test('with reduced motion the book opens at once and its pages swap without turning', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/previews/how-to-play')
    await expect(page.locator('.book-viewer')).toHaveAttribute('data-phase', 'open')
    await expect(page.locator('.book-cover')).toHaveCount(0)
    await expect(page.locator('.book-dialog .book')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    // Read at once: a page turning would still show its leaf and the old count.
    const after = await page.evaluate(() => ({
      leaves: document.querySelectorAll('.book-leaf').length,
      count: document.querySelector('.book-count')?.textContent,
      turning: document
        .getAnimations()
        .some((a) =>
          JSON.stringify((a.effect as KeyframeEffect).getKeyframes()).includes('rotate'),
        ),
    }))
    expect(after).toEqual({ leaves: 0, count: expect.stringContaining('2–3 of '), turning: false })
  })

  test('the game-over heading takes focus without a focus ring', async ({ page }) => {
    await page.goto('/previews/over')
    const heading = page.locator('.over-heading')
    await expect(heading).toBeFocused()
    await expect(heading).toHaveCSS('outline-style', 'none')
  })

  test('every face on the cards preview fits', async ({ page }, testInfo) => {
    const problems: string[] = []
    for (const size of DESKTOP_SIZES) {
      await page.setViewportSize(size)
      await page.goto('/previews/cards')
      await expect(page.locator('.preview-cards')).toBeVisible()
      problems.push(...(await cardArt(page, size)))
      problems.push(...(await facesFit(page, size)))
      if (size.width === 1280) {
        await screenshot(page, testInfo, `layout-cards-${size.width}x${size.height}`)
      }
    }
    expect(problems).toEqual([])
  })
})
