/// <reference lib="dom" />
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { previewMotion } from '../src/preview/previewGame.ts'
import type { MotionScript } from '../src/preview/previewGame.ts'
import { LOST_SHOW_MS } from '../src/motion/tokens.ts'

export interface Size {
  name: string
  width: number
  height: number
}

export const PHONE: Size = { name: '390x844', width: 390, height: 844 }
export const PHONE_ON_ITS_SIDE: Size = { name: 'landscape 844x390', width: 844, height: 390 }
export const PHONE_SIZES: Size[] = [
  { name: '360x740', width: 360, height: 740 },
  PHONE,
  PHONE_ON_ITS_SIDE,
]

// The usual window, a narrow one, and the least room of any computer.
export const COMPUTER: Size = { name: 'computer 1280x800', width: 1280, height: 800 }
export const NARROW_COMPUTER: Size = { name: 'computer 900x700', width: 900, height: 700 }
export const SHORT_LAPTOP: Size = { name: 'laptop 1024x600', width: 1024, height: 600 }

// The style sheets change at 900px across and at 600, 680 and 720px down; there is one here for each band.
export const COMPUTER_SIZES: Size[] = [
  NARROW_COMPUTER,
  SHORT_LAPTOP,
  COMPUTER,
  { name: 'computer 1920x1080', width: 1920, height: 1080 },
]

export interface AuditArgs {
  width: number
  height: number
  // Each must match at least one visible element.
  required: string[]
  counts?: Record<string, number>
  // Every visible match must sit inside the viewport and every box that clips it.
  inView: string[]
  // Boxes that must not cover one another.
  apart: string[]
  // The table fits the screen; only the room list and lobby may scroll the page.
  pageScrolls: boolean
  // Touch targets matter only under a coarse pointer, which the phone project emulates.
  touch: boolean
  // Only controls inside this box get the touch check, such as a panel open over the table.
  touchIn?: string
}

// Runs in the page, so it can't use anything from this module.
function auditPage({
  width,
  height,
  required,
  counts = {},
  inView,
  apart,
  pageScrolls,
  touch,
  touchIn,
}: AuditArgs): string[] {
  const problems: string[] = []
  const doc = document.documentElement

  const describe = (el: Element) => {
    const classes = [...el.classList].slice(0, 2).join('.')
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''
    return `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ''} "${label.slice(0, 32)}"`
  }
  const shown = (el: Element) => {
    if (!el.checkVisibility({ visibilityProperty: true })) return false
    const box = el.getBoundingClientRect()
    return box.width > 1 && box.height > 1
  }
  const round = (n: number) => Math.round(n)
  const place = (box: DOMRect) =>
    `at ${round(box.left)},${round(box.top)} ${round(box.width)}x${round(box.height)}`

  if (doc.scrollWidth > width) problems.push(`scrolls sideways: ${doc.scrollWidth}px > ${width}px`)
  if (!pageScrolls && doc.scrollHeight > window.innerHeight) {
    problems.push(`scrolls down: ${doc.scrollHeight}px > ${window.innerHeight}px`)
  }

  for (const selector of required) {
    if (![...document.querySelectorAll(selector)].some(shown)) problems.push(`missing ${selector}`)
  }
  for (const [selector, want] of Object.entries(counts)) {
    const found = [...document.querySelectorAll(selector)].filter(shown).length
    if (found !== want) problems.push(`${found} visible ${selector}, expected ${want}`)
  }

  const nudge = (start: number, end: number, from: number, to: number) => {
    if (start < from) return start - from
    if (end > to) return Math.min(end - to, start - from)
    return 0
  }
  const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll'
  // Unlike scrollIntoView, never scrolls an overflow:hidden box, which a person can't scroll either.
  const reveal = (el: Element) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up)
      const y = scrolls(style.overflowY)
      const x = scrolls(style.overflowX)
      if (!x && !y) continue
      const box = el.getBoundingClientRect()
      const outer = up.getBoundingClientRect()
      const top = outer.top + up.clientTop
      const left = outer.left + up.clientLeft
      if (y) up.scrollTop += nudge(box.top, box.bottom, top, top + up.clientHeight)
      if (x) up.scrollLeft += nudge(box.left, box.right, left, left + up.clientWidth)
    }
    if (!pageScrolls) return
    const box = el.getBoundingClientRect()
    // The chat's button stays put while the page scrolls, so what it covers has to clear it too.
    const chat = document.querySelector('.chat-button')?.getBoundingClientRect()
    const under = chat && !el.closest('.chat') && box.right > chat.left && box.left < chat.right
    const foot = under ? chat.top : height
    window.scrollBy(nudge(box.left, box.right, 0, width), nudge(box.top, box.bottom, 0, foot))
  }

  for (const selector of inView) {
    for (const el of [...document.querySelectorAll(selector)].filter(shown)) {
      let box = el.getBoundingClientRect()
      if (pageScrolls && (box.top < 0 || box.bottom > height)) {
        window.scrollBy(0, box.top - Math.max(0, (height - box.height) / 2))
        box = el.getBoundingClientRect()
      }
      if (box.left < -1 || box.top < -1 || box.right > width + 1 || box.bottom > height + 1) {
        problems.push(`${selector} ${describe(el)} off screen ${place(box)}`)
        continue
      }
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const style = getComputedStyle(up)
        if (style.display === 'contents') continue
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
        const clip = up.getBoundingClientRect()
        if (
          box.left < clip.left - 1 ||
          box.top < clip.top - 1 ||
          box.right > clip.right + 1 ||
          box.bottom > clip.bottom + 1
        ) {
          problems.push(`${selector} ${describe(el)} ${place(box)} cut off by ${describe(up)}`)
          break
        }
      }
    }
  }

  const solid = apart.flatMap((selector) =>
    [...document.querySelectorAll(selector)].filter(shown).map((el) => ({ selector, el })),
  )
  for (const [i, a] of solid.entries()) {
    for (const b of solid.slice(i + 1)) {
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const p = a.el.getBoundingClientRect()
      const q = b.el.getBoundingClientRect()
      const x = Math.min(p.right, q.right) - Math.max(p.left, q.left)
      const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
      if (x > 1 && y > 1) {
        problems.push(`${describe(a.el)} ${place(p)} overlaps ${describe(b.el)} ${place(q)}`)
      }
    }
  }

  const run = (el: Element, fixed: number, from: number, to: number, across: boolean) => {
    let best = 0
    let mid = Number.NaN
    let start = 0
    let length = 0
    for (let t = Math.floor(from); t <= Math.ceil(to); t++) {
      const hit = across
        ? document.elementFromPoint(t + 0.5, fixed)
        : document.elementFromPoint(fixed, t + 0.5)
      if (hit !== null && el.contains(hit)) {
        if (length === 0) start = t
        length++
        if (length > best) {
          best = length
          mid = start + length / 2
        }
      } else {
        length = 0
      }
    }
    return { length: best, mid }
  }

  const controls = document.querySelectorAll(
    'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"]',
  )
  const touched = [...controls].filter((el) => shown(el) && (!touchIn || el.closest(touchIn)))
  for (const el of touch ? touched : []) {
    // The preview's own links never appear in the game.
    if (el.closest('.preview-nav')) continue
    // A control in a scrolling list counts once scrolled to; whether the list fits is checked above.
    reveal(el)
    const box = el.getBoundingClientRect()
    // Room around the box catches a touch target drawn bigger than the control.
    const pad = 24
    let across = run(el, box.top + box.height / 2, box.left - pad, box.right + pad, true)
    let down = { length: 0, mid: Number.NaN }
    if (across.length > 0) {
      down = run(el, across.mid, box.top - pad, box.bottom + pad, false)
      across = run(el, down.mid, box.left - pad, box.right + pad, true)
    }

    let needWidth = 44
    const hand = el.parentElement?.closest('.hand')
    if (hand && el.parentElement === hand) {
      const cards = hand.children.length
      // An 8-card hand (yours, on your turn) leaves each overlapped card 40 to 43px on a phone
      // under 400px held upright. Bigger hands keep the 28% strip that table.css promises.
      if (cards === 8 && width < 400 && height > width) needWidth = 40
      else if (cards > 8) needWidth = Math.min(44, Math.floor(box.width * 0.28) - 1)
    }
    if (across.length < needWidth || down.length < 44) {
      const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      const over = middle && !el.contains(middle) ? `, ${describe(middle)} on top` : ''
      problems.push(
        `small touch target ${describe(el)}: ${across.length}x${down.length} ${place(box)}${over}`,
      )
    }
  }

  for (const el of document.querySelectorAll('*')) {
    const style = getComputedStyle(el)
    const stuckY = style.overflowY === 'hidden' && el.scrollTop !== 0
    const stuckX = style.overflowX === 'hidden' && el.scrollLeft !== 0
    if (stuckY || stuckX) {
      problems.push(
        `${describe(el)} is scrolled by ${el.scrollLeft},${el.scrollTop} with overflow hidden`,
      )
    }
  }

  return problems
}

const clockHeld = new WeakSet<Page>()

// Resolves once fonts are in and nothing on the page is still on its way somewhere, so what is
// measured next is where it rests. Whatever moves is put at its end, since frameByFrame is what looks
// at the way there. Endless glows and the countdown bars don't count.
export async function settled(page: Page): Promise<void> {
  if (clockHeld.has(page)) throw new Error('This page moves only through frameByFrame')
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const moving = () =>
      document
        .getAnimations()
        .filter(
          (a) => a.playState === 'running' && Number(a.effect?.getComputedTiming().endTime) < 3_000,
        )
    // A change starts its transition a frame later, so look only after two.
    for (let calm = 0; calm < 2; calm++) {
      await frame()
      await document.fonts.ready
      const running = moving()
      if (running.length === 0) continue
      for (const animation of running) animation.finish()
      calm = -1
    }
  })
}

// The violet light that marks cards, as computed styles write it.
const GLOW = '158, 92, 255'
// Your own Giant Shield's blue.
const SHIELD_GLOW = '79, 160, 255'

const FRAME_MS = 200
const loopMs = (script: MotionScript) =>
  previewMotion(script).beats.reduce((sum, beat) => sum + beat.ms, 0)
export const MOTION_LOOP_MS = loopMs('cards')
export const DEAL_LOOP_MS = loopMs('deal')
export const FORCE_FIELD_LOOP_MS = loopMs('force-field')

// Plays a page's timers and animations by hand, FRAME_MS at a time, and calls look after each. The
// same moments come up in every run, however slow the machine is.
export async function frameByFrame(
  page: Page,
  url: string,
  totalMs: number,
  look: (frame: number) => Promise<void>,
): Promise<void> {
  if (!clockHeld.has(page)) {
    clockHeld.add(page)
    await page.clock.install({ time: 0 })
    // Far ahead, since the clock runs until it is paused and can't pause in its own past.
    await page.clock.pauseAt(3_600_000)
  }
  // Timers alone would leave animations playing in real time between two looks.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Animation.enable')
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
  await page.goto(url)
  await expect(page.locator('.table-frame')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  for (let i = 0; i * FRAME_MS < totalMs; i++) {
    await page.clock.runFor(FRAME_MS)
    await page.evaluate(async (ms) => {
      // React and promises run on real messages, which the paused clock leaves alone.
      const flush = async () => {
        for (let n = 0; n < 4; n++) {
          await new Promise<void>((resolve) => {
            const { port1, port2 } = new MessageChannel()
            port1.onmessage = () => resolve()
            port2.postMessage(null)
          })
        }
      }
      const held = window as unknown as { heldAnimations?: WeakSet<Animation> }
      const seen = (held.heldAnimations ??= new WeakSet())
      const hold = () => {
        for (const animation of document.getAnimations()) {
          if (seen.has(animation)) continue
          seen.add(animation)
          animation.pause()
          animation.currentTime = 0
        }
      }
      const known = document.getAnimations().filter((animation) => seen.has(animation))
      await flush()
      hold()
      for (const animation of known) {
        const at = Number(animation.currentTime) + ms
        if (at >= Number(animation.effect?.getComputedTiming().endTime)) animation.finish()
        else animation.currentTime = at
      }
      await flush()
      hold()
    }, FRAME_MS)
    await look(i)
  }
  await cdp.detach()
}

export async function audit(
  page: Page,
  size: Size,
  checks: Omit<AuditArgs, 'width' | 'height'>,
  // Measures a page mid-move, as frameByFrame holds it.
  { moving = false } = {},
): Promise<string[]> {
  if (!moving) await settled(page)
  const problems = await page.evaluate(auditPage, { ...checks, ...size })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

const TABLE_PARTS = [
  '.table-header',
  '.seat',
  '.pile',
  '.table-status > :not(.visually-hidden)',
  '.play-status > :not(.visually-hidden)',
  '.table-hand > *',
  '.your-seat',
  '.hand:not([data-scroll]) > .card',
  '.hand-detail > .card',
  '.seat-front-card',
  '.chat-button',
  '.turn-coin[data-on]',
  '.shield-badge',
  '.button',
]

// Seats are counted, since a seat hidden by the layout would otherwise pass every other check.
export function tableChecks(seats: number, touch = true, inFront = 0) {
  return {
    required: ['.table-header', '.pile', '.table-hand > *'],
    counts: { '.seat': seats, '.seat-front-card': inFront },
    inView: TABLE_PARTS,
    apart: ['.table-header', '.seat', '.pile', '.table-status', '.table-hand'],
    pageScrolls: false,
    touch,
  }
}

// The discard pile's viewer, open over the table: the table stays laid out under it, the panel
// fits the screen, and only its controls take a touch.
export function discardViewerChecks(seats: number, touch = true, inFront = 0) {
  const table = tableChecks(seats, touch, inFront)
  const panel = ['.discard-panel', '.discard-top', '.discard-hint', '.discard-close']
  return {
    ...table,
    required: [...table.required, ...panel],
    inView: [...table.inView, ...panel, '.discard-cards', '.discard-detail[data-shown] > .card'],
    touchIn: '.discard-panel',
  }
}

// Runs in the page, so it can't use anything from this module.
function shapePage({ ring }: { ring: boolean }): string[] {
  const problems: string[] = []
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect()
    return el.checkVisibility() && box.width > 1 && box.height > 1
  }
  const middle = (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })

  for (const seat of [...document.querySelectorAll('.seat')].filter(shown)) {
    const name = seat.querySelector('.seat-name')?.textContent ?? '?'
    const fan = seat.querySelector('.fan')
    if (!fan || !shown(fan)) {
      problems.push(`seat ${name} shows no cards`)
      continue
    }
    const backs = fan.querySelectorAll('.card-back').length
    const count = Number(fan.querySelector('.stack-count')?.textContent)
    if (backs !== count) problems.push(`seat ${name} fans ${backs} backs for ${count} cards`)
    const f = fan.getBoundingClientRect()
    const s = seat.getBoundingClientRect()
    if (f.left < s.left - 1 || f.right > s.right + 1) {
      problems.push(`seat ${name}'s fan ${Math.round(f.width)}px spills out of its seat`)
    }
    const piles = document.querySelector('.table-center')
    const cards = fan.querySelector('.fan-cards')
    if (!cards) {
      problems.push(`seat ${name}'s fan has no .fan-cards to turn towards the piles`)
      continue
    }
    if (piles && !seat.closest('.table-hand')) {
      const to = middle(piles.getBoundingClientRect())
      const from = middle(f)
      const turn = getComputedStyle(cards).rotate
      const a = ((turn === 'none' ? 0 : Number.parseFloat(turn)) * Math.PI) / 180
      // The cards' tops point along (sin a, -cos a) once turned; they should point at the piles.
      if (Math.sin(a) * (to.x - from.x) - Math.cos(a) * (to.y - from.y) <= 0) {
        problems.push(`seat ${name}'s fan, turned ${turn}, faces away from the piles`)
      }
    }
    const badge = fan.querySelector('.stack-count')
    if (badge && getComputedStyle(badge).rotate !== 'none') {
      problems.push(`seat ${name}'s card count is turned`)
    }
  }

  const center = document.querySelector('.table-center')
  const surface = document.querySelector('.table-surface')
  if (ring && center && surface) {
    const piles = middle(center.getBoundingClientRect())
    const seats = [...document.querySelectorAll<HTMLElement>('.seat-slot[data-seat-index]')]
      .filter(shown)
      .sort((a, b) => Number(a.dataset.seatIndex) - Number(b.dataset.seatIndex))
      .map((slot) => {
        const box = slot.querySelector('.seat')!.getBoundingClientRect()
        const { x, y } = middle(box)
        const turn = (Math.atan2(piles.x - x, y - piles.y) * 180) / Math.PI
        return { box, dx: x - piles.x, angle: (turn + 360) % 360 }
      })
    const angles = seats.map((s) => Math.round(s.angle)).join(', ')
    for (const [i, seat] of seats.entries()) {
      if (i > 0 && seat.angle <= seats[i - 1].angle) {
        problems.push(`seats not clockwise around the piles: ${angles}`)
        break
      }
    }
    // The table is a rectangle, so angles stretch; a seat a whole step off has taken a neighbour's place.
    const step = 360 / (seats.length + 1)
    for (const [i, seat] of seats.entries()) {
      if (Math.abs(seat.angle - step * (i + 1)) >= step) {
        problems.push(`seats not evenly around the piles: ${angles}, ${Math.round(step)}° apart`)
        break
      }
    }
    const lefts = seats.filter((s) => s.dx < -10).length
    const rights = seats.filter((s) => s.dx > 10).length
    if (lefts !== rights) problems.push(`${lefts} seats left of the piles but ${rights} right`)
    if (seats.length === 2) {
      const c = center.getBoundingClientRect()
      const level = (b: DOMRect) => b.bottom > c.top && b.top < c.bottom
      const beside = (side: 'left' | 'right') =>
        seats.filter(
          ({ box }) =>
            level(box) && (side === 'left' ? box.right <= c.left + 1 : box.left >= c.right - 1),
        ).length
      if (beside('left') !== 1 || beside('right') !== 1) {
        problems.push(
          `the two opponents sit ${beside('left')} beside the piles on the left and ${beside('right')} on the right`,
        )
      }
    }
  }

  return problems
}

// A phone on its side lines the seats up in a row above the piles instead of around them.
const ringAt = (size: Size) => !(size.width > size.height && size.height <= 500)

// Where things sit, which the box checks above can't see: a fan per seat facing the piles, seats
// evenly around the piles.
export async function tableShape(page: Page, size: Size): Promise<string[]> {
  const problems = await page.evaluate(shapePage, { ring: ringAt(size) })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page, like auditPage.
function frontPage({ ring }: { ring: boolean }): string[] {
  const problems: string[] = []
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect()
    return el.checkVisibility() && box.width > 1 && box.height > 1
  }
  const round = (n: number) => Math.round(n)
  const place = (box: DOMRect) =>
    `at ${round(box.left)},${round(box.top)} ${round(box.width)}x${round(box.height)}`
  const middle = (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
  const parts = [
    '.table-header',
    '.seat',
    '.fan',
    '.seat-label',
    '.seat-marks',
    '.pile',
    '.hand > .card',
    '.hand-empty',
    '.your-seat',
    '.table-status',
    '.window-panel',
    '.chat-button',
    '.seat-front-card',
  ]
  const others = parts.flatMap((selector) =>
    [...document.querySelectorAll(selector)].filter(shown).map((el) => ({ selector, el })),
  )
  for (const card of [...document.querySelectorAll('.seat-front-card')].filter(shown)) {
    const box = card.getBoundingClientRect()
    // Yours lies beside your hand, in room of its own.
    const mine = card.closest('.your-place')
    const seat = card.closest('.seat') ?? mine
    const who = seat?.querySelector('.seat-name')?.textContent ?? 'your'
    if (!seat) {
      problems.push(`a card in front ${place(box)} has no seat`)
      continue
    }
    const s = seat.getBoundingClientRect()
    if (
      !mine &&
      (box.left < s.left - 1 ||
        box.top < s.top - 1 ||
        box.right > s.right + 1 ||
        box.bottom > s.bottom + 1)
    ) {
      problems.push(`${who} card in front ${place(box)} spills out of its seat ${place(s)}`)
    }
    for (const { selector, el } of others) {
      if (el === card || el.contains(card)) continue
      // Cards laid down together overlap like a hand.
      if (el.parentElement === card.parentElement) continue
      const q = el.getBoundingClientRect()
      const x = Math.min(box.right, q.right) - Math.max(box.left, q.left)
      const y = Math.min(box.bottom, q.bottom) - Math.max(box.top, q.top)
      if (x > 1 && y > 1) {
        problems.push(`${who} card in front ${place(box)} overlaps ${selector} ${place(q)}`)
      }
    }
    const inHand = document.querySelector<HTMLElement>('.hand > .card')?.offsetWidth ?? 0
    const width = (card as HTMLElement).offsetWidth
    if (mine && width < inHand - 1) {
      problems.push(`your card in front is ${width}px wide, not ${inHand}px`)
    }
    const fan = seat.querySelector('.fan')
    const piles = document.querySelector('.table-center')
    const toward = seat.closest('.seat-slot')?.getAttribute('data-toward')
    if (ring && fan && piles && toward !== undefined) {
      if (toward !== 'left' && toward !== 'right') {
        problems.push(`${who} seat has no side toward the piles (${toward})`)
        continue
      }
      const sign = toward === 'left' ? -1 : 1
      const f = fan.getBoundingClientRect()
      const across = middle(f).x
      if ((middle(box).x - across) * sign <= 0) {
        problems.push(`${who} card in front should lie ${toward} of the fan, nearer the piles`)
      }
      // A seat straight across from you has the piles below it, so either side will do there.
      if ((middle(piles.getBoundingClientRect()).x - across) * sign < -f.width / 2) {
        problems.push(`${who} seat lays its cards ${toward}, but the piles lie the other way`)
      }
    }
  }
  return problems
}

// A card laid down in front of a seat sits inside that seat, clear of everything else, and around
// the table it lies on the fan's side nearer the piles.
export async function frontCards(page: Page, size: Size): Promise<string[]> {
  const problems = await page.evaluate(frontPage, { ring: ringAt(size) })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page, like auditPage.
function readyPage({
  want,
  still,
  glow,
}: {
  want: number
  still: boolean
  glow: string
}): string[] {
  const problems: string[] = []
  const cards = [...document.querySelectorAll<HTMLElement>('.hand > .card[data-ready]')]
  if (cards.length !== want) problems.push(`${cards.length} cards rise and glow, expected ${want}`)
  const panel = document.querySelector('.window-panel')?.getBoundingClientRect()
  for (const card of cards) {
    const name = card.getAttribute('aria-label')?.split(/[,:]/)[0]
    const { boxShadow, animationName, transitionDuration } = getComputedStyle(card)
    // The fan places a card with translate and rotate, so taking transform off leaves it at rest.
    card.style.transition = 'none'
    const box = card.getBoundingClientRect()
    card.style.transform = 'none'
    const rest = card.getBoundingClientRect()
    card.style.removeProperty('transform')
    card.getBoundingClientRect()
    card.style.removeProperty('transition')
    const rise = rest.top - box.top
    if (rise < rest.height * 0.05) {
      problems.push(`${name} is ready but rises ${Math.round(rise)}px out of the fan`)
    }
    if (!boxShadow.includes(glow)) problems.push(`${name} is ready but doesn't glow`)
    if (animationName !== 'none') problems.push(`${name} glows with an animation, ${animationName}`)
    if (still && transitionDuration.split(',').some((d) => parseFloat(d) > 0)) {
      problems.push(`${name} slides up although motion is reduced`)
    }
    if (
      panel &&
      Math.min(box.right, panel.right) - Math.max(box.left, panel.left) > 1 &&
      Math.min(box.bottom, panel.bottom) - Math.max(box.top, panel.top) > 1
    ) {
      problems.push(`${name}, raised, covers the window panel`)
    }
  }
  return problems
}

// The hand cards that can answer an open window rise a little out of the fan with a still
// violet glow, clear of the window's buttons. With reduced motion they rise the same, without sliding.
export async function readyCards(
  page: Page,
  size: Size,
  want: number,
  { still = false } = {},
): Promise<string[]> {
  const problems = await page.evaluate(readyPage, { want, still, glow: GLOW })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// These run in the page, like auditPage.
function artPage(): string[] {
  const problems: string[] = []
  const pictures = [...document.querySelectorAll<HTMLImageElement>('.card-art img')]
  const nameOf = (img: Element) =>
    img.closest('.card')?.getAttribute('aria-label')?.split(/[,:]/)[0]
  for (const img of pictures) {
    if (!img.complete || img.naturalWidth === 0) problems.push(`no art for ${nameOf(img)}`)
  }
  return problems
}

async function backPage(): Promise<string[]> {
  const back = document.querySelector('.card-back')
  if (!back) return []
  const url = /url\("?([^")]+)"?\)/.exec(getComputedStyle(back).backgroundImage)?.[1]
  if (!url) return ['the card backs have no picture']
  const picture = new Image()
  picture.src = url
  try {
    await picture.decode()
    return []
  } catch {
    return ['the card back picture does not load']
  }
}

export async function cardArt(page: Page, size: Size): Promise<string[]> {
  let problems = await page.evaluate(artPage)
  for (let tries = 0; problems.length > 0 && tries < 40; tries++) {
    await page.waitForTimeout(250)
    problems = await page.evaluate(artPage)
  }
  problems.push(...(await page.evaluate(backPage)))
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Offsets are measured inside the card's sheet, so a tilted card in a fanned hand measures as if it
// stood straight.
function facePage(): string[] {
  const problems: string[] = []
  for (const card of document.querySelectorAll<HTMLElement>('.card[data-art]')) {
    // A phone leaves the cards in front of seats out of its layout.
    if (!card.checkVisibility()) continue
    const sheet = card.querySelector<HTMLElement>('.card-sheet')!
    const text = card.querySelector<HTMLElement>('.card-text')
    const name = card.querySelector<HTMLElement>('.card-name')
    const label = card.getAttribute('aria-label')?.split(/[,:]/)[0]
    if (!name || getComputedStyle(name).display === 'none') {
      problems.push(`${label}: no name`)
      continue
    }
    const rarity = card.querySelector<HTMLElement>('.card-rarity')
    const at = card.getBoundingClientRect()
    const tier = rarity?.getBoundingClientRect()
    if (card.dataset.rarity && (!tier || tier.width < at.width * 0.2)) {
      problems.push(`${label}: doesn't show its rarity`)
    }
    if (rarity && rarity.offsetWidth > sheet.clientWidth) {
      problems.push(`${label}: its rarity runs off the card`)
    }
    const nameFoot = name.offsetTop + name.offsetHeight
    if (name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1) {
      problems.push(`${label}: name cut off`)
    }
    if (
      nameFoot > sheet.clientHeight + 1 ||
      name.offsetLeft < -1 ||
      name.offsetLeft + name.offsetWidth > sheet.clientWidth + 1
    ) {
      problems.push(`${label}: name runs off the card`)
    }
    if (!text) continue
    if (getComputedStyle(text).display === 'none') {
      problems.push(`${label}: rules hidden`)
      continue
    }
    if (text.scrollHeight > text.clientHeight + 1) {
      problems.push(`${label}: rules cut off, ${text.scrollHeight}px in ${text.clientHeight}px`)
    }
    if (text.offsetTop + text.offsetHeight > sheet.clientHeight + 1) {
      problems.push(`${label}: rules run past the card's foot`)
    }
    if (text.offsetTop < nameFoot - 1) problems.push(`${label}: rules cover the name`)
  }
  return problems
}

export async function facesFit(page: Page, size: Size): Promise<string[]> {
  await settled(page)
  const problems = await page.evaluate(facePage)
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page. Presses must reach the table, so nothing the motion draws (flying cards,
// bursts, banners, the turn glow) may take one. A point test can't see such layers at all, so
// their computed pointer-events are the guard.
function clearPage(): string[] {
  const problems: string[] = []
  const layers = '.motion-layer, .motion-layer *, .turn-aura, .turn-coin-flyer, .turn-coin-flyer *'
  for (const el of document.querySelectorAll(layers)) {
    if (getComputedStyle(el).pointerEvents !== 'none') {
      problems.push(`${el.className || el.tagName} takes presses`)
    }
  }
  return problems
}

interface ShownCard {
  kind: string
  // Where its middle is, and how wide it is.
  x: number
  y: number
  w: number
}

// Runs in the page. The cards taken from you that show their face, wherever they are.
function lostPage(): ShownCard[] {
  return [...document.querySelectorAll<HTMLElement>('.motion-lost .motion-face')].flatMap(
    (face) => {
      if (getComputedStyle(face).opacity === '0') return []
      const { left, top, width, height } = face.getBoundingClientRect()
      const [x, y, w] = [left + width / 2, top + height / 2, width].map(Math.round)
      return [{ kind: face.dataset.kind!, x, y, w }]
    },
  )
}

// Steps through the stolen cards preview: each card taken from you must stand still, face up and
// clear of the others, long enough to be read, and then go face down to whoever took it.
export async function lostCards(
  page: Page,
  size: Size,
  shot: () => Promise<void>,
): Promise<string[]> {
  const { beats } = previewMotion('stolen')
  const gone = beats.slice(1).map(({ game }, i) => {
    const kept = new Set(game.hand!.map((card) => card.id))
    return beats[i].game.hand!.filter((card) => !kept.has(card.id)).map((card) => card.kind)
  })
  const still = new Map<string, { at: string; frames: number; w: number }>()
  const longest = new Map<string, { frames: number; w: number }>()
  const problems: string[] = []
  let shots = 0
  await frameByFrame(page, '/previews/stolen', loopMs('stolen'), async () => {
    const cards = await page.evaluate(lostPage)
    for (const [i, { kind, x, y, w }] of cards.entries()) {
      const at = `${x},${y}`
      const run = still.get(kind)
      const now = { at, w, frames: run?.at === at ? run.frames + 1 : 1 }
      still.set(kind, now)
      if (now.frames > (longest.get(kind)?.frames ?? 0)) longest.set(kind, now)
      if (now.frames < 2) continue
      const [across, down] = [w / 2, (w * 1.4) / 2]
      if (x < across || x > size.width - across || y < down || y > size.height - down) {
        problems.push(`${kind} runs off the screen`)
      }
      for (const other of cards.slice(i + 1)) {
        const apart = Math.abs(other.x - x) >= w || Math.abs(other.y - y) >= w * 1.4
        if (!apart && still.get(other.kind)?.at === `${other.x},${other.y}`) {
          problems.push(`${kind} and ${other.kind} overlap while they are shown`)
        }
      }
    }
    if (cards.length > 1 && cards.every(({ kind }) => still.get(kind)!.frames === 3)) {
      shots++
      if (shots === 1) await shot()
    }
  })
  for (const kinds of gone) {
    const wide = kinds.length <= 2 ? 0.9 : 0.3
    const played = Math.min(size.width >= 768 && size.height >= 600 ? 210 : 168, size.width * 0.44)
    const least = Math.min(played, (size.height * 0.4) / 1.4) * wide
    for (const kind of kinds) {
      const { frames = 0, w = 0 } = longest.get(kind) ?? {}
      if (frames * FRAME_MS < LOST_SHOW_MS - FRAME_MS) {
        problems.push(`${kind} stands still for only ${frames * FRAME_MS} ms`)
      }
      if (w < least) problems.push(`${kind} shows only ${w}px wide`)
    }
  }
  return [...new Set(problems)].map((problem) => `${size.name}: ${problem}`)
}

export async function motionClear(page: Page, size: Size): Promise<string[]> {
  const problems = await page.evaluate(clearPage)
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page. Each force field stands round its player's cards, its front towards the piles,
// and stays on the screen.
function fieldPage(): { seats: string[]; problems: string[] } {
  const seats: string[] = []
  const problems: string[] = []
  const piles = document.querySelector('.table-center .piles, .table-center')!
  const middle = piles.getBoundingClientRect()
  for (const field of document.querySelectorAll<HTMLElement>('.motion-field')) {
    const seat = field.dataset.fieldSeat!
    seats.push(seat)
    const box = field.getBoundingClientRect()
    const theirs = document.querySelector(`.seat[data-seat-id="${seat}"]`)
    const cards = theirs
      ? theirs.querySelectorAll('.fan-cards > .card')
      : document.querySelectorAll('.player-hand .hand > .card')
    if (cards.length === 0) problems.push(`no cards under the force field for ${seat}`)
    for (const card of cards) {
      const { left, right, top, bottom } = card.getBoundingClientRect()
      if (
        left < box.left - 1 ||
        right > box.right + 1 ||
        top < box.top - 1 ||
        bottom > box.bottom + 1
      ) {
        problems.push(`a card of ${seat} sticks out of its force field`)
      }
    }
    if (
      box.left < -1 ||
      box.top < -1 ||
      box.right > window.innerWidth + 1 ||
      box.bottom > window.innerHeight + 1
    ) {
      const at = [box.left, box.top, box.right, box.bottom].map(Math.round).join()
      problems.push(`the force field for ${seat} is cut off by the screen (${at})`)
    }
    const [x, y] = getComputedStyle(field).getPropertyValue('--front').split(' ')
    const far = (px: number, py: number) =>
      Math.hypot(px - (middle.left + middle.right) / 2, py - (middle.top + middle.bottom) / 2)
    const front = far(box.left + Number.parseFloat(x), box.top + Number.parseFloat(y))
    if (front > far((box.left + box.right) / 2, (box.top + box.bottom) / 2)) {
      problems.push(`the force field for ${seat} faces away from the piles`)
    }
  }
  return { seats, problems }
}

// Steps through a force field preview and checks each field over the players it should show on, in
// order. `shot` is called with each player once their field is fully up.
export async function forceFields(
  page: Page,
  url: string,
  size: Size,
  {
    seats = ['p1', 'p0'],
    loopMs: total = FORCE_FIELD_LOOP_MS,
  }: { seats?: string[]; loopMs?: number },
  shot: (seat: string) => Promise<void>,
): Promise<string[]> {
  const problems: string[] = []
  const frames: Record<string, number> = {}
  await page.setViewportSize(size)
  await frameByFrame(page, url, total, async () => {
    const now = await page.evaluate(fieldPage)
    problems.push(...now.problems.map((problem) => `${size.name}: ${problem}`))
    problems.push(...(await motionClear(page, size)))
    for (const seat of now.seats) frames[seat] = (frames[seat] ?? 0) + 1
    const up = now.seats.find((seat) => frames[seat] === 6)
    if (up) await shot(up)
  })
  const seen = Object.keys(frames)
  if (seen.join() !== seats.join())
    problems.push(`${size.name}: force fields over [${seen.join()}]`)
  return [...new Set(problems)]
}

// The smallest table and the fullest, everyone still in with a force field up at once.
export const FORCE_FIELD_TABLES = [2, 6].map((players) => ({
  mode: `force-field-${players}`,
  seats: ['p0', 'p1', 'p2', 'p3', 'p4'].slice(0, players),
  loopMs: loopMs('force-fields'),
}))

// How to play, open over the room list as a rule book: the book, its pages and its controls sit
// on screen and clear of one another, and only the controls take a touch.
export function rulesDialogChecks(touch = true) {
  const parts = [
    '.book-dialog .book',
    '.book-dialog .book-slot',
    '.book-close',
    '.book-back',
    '.book-next',
    '.book-count',
  ]
  return {
    required: parts,
    inView: parts,
    apart: ['.book-dialog .book', '.book-close', '.book-back', '.book-next', '.book-count'],
    pageScrolls: true,
    touch,
    touchIn: '.book-dialog',
  }
}

interface BookPage {
  problems: string[]
  kinds: string[]
  // Pictures not loaded yet, worth waiting for.
  unloaded: string[]
}

// Runs in the page, so it can't use anything from this module.
function bookPage(): BookPage {
  const problems: string[] = []
  const kinds: string[] = []
  const unloaded: string[] = []
  const pages = document.querySelectorAll<HTMLElement>('.book-dialog .book-slot[data-page]')
  for (const page of pages) {
    const name = `page ${page.dataset.page}`
    const text = page.querySelector<HTMLElement>('.book-text')!
    if (text.hasAttribute('data-tall')) problems.push(`${name} scrolls inside`)
    if (text.scrollHeight > text.clientHeight + 1) {
      problems.push(`${name} runs past its foot: ${text.scrollHeight}px in ${text.clientHeight}px`)
    }
    if (text.scrollWidth > text.clientWidth + 1) problems.push(`${name} runs out sideways`)
    const box = text.getBoundingClientRect()
    for (const el of text.querySelectorAll('h3, h4, p, li, .book-art, .book-contents')) {
      const b = el.getBoundingClientRect()
      if (
        b.top < box.top - 1 ||
        b.bottom > box.bottom + 1 ||
        b.left < box.left - 1 ||
        b.right > box.right + 1
      ) {
        problems.push(`${name}: "${el.textContent?.slice(0, 24)}" is cut off`)
      }
    }
    const size = Number.parseFloat(getComputedStyle(text).fontSize)
    if (size < 14) problems.push(`${name} is set in ${size}px type`)
    for (const item of page.querySelectorAll<HTMLElement>('li[data-kind]')) {
      kinds.push(item.dataset.kind!)
      const img = item.querySelector('img')
      if (img ? !img.complete || img.naturalWidth === 0 : !item.querySelector('.book-glyph')) {
        unloaded.push(item.dataset.kind!)
      }
    }
  }
  if (pages.length === 0) problems.push('no page shows')
  return { problems, kinds, unloaded }
}

// Opens nothing: reads the book already open, turning to its last page with the arrow keys, and
// returns what doesn't fit on any page and the cards found.
export async function rulesFit(page: Page, size: Size) {
  const problems: string[] = []
  const kinds: string[] = []
  const book = page.locator('.book-viewer[data-phase="open"] .book:not([data-turning])')
  for (let turns = 0; turns < 60; turns++) {
    await book.waitFor()
    let read = await page.evaluate(bookPage)
    for (let tries = 0; read.unloaded.length > 0 && tries < 40; tries++) {
      await page.waitForTimeout(250)
      read = await page.evaluate(bookPage)
    }
    problems.push(...read.problems, ...read.unloaded.map((kind) => `no art for ${kind}`))
    kinds.push(...read.kinds)
    if ((await page.locator('.book-next').getAttribute('aria-disabled')) === 'true') break
    const count = page.locator('.book-count')
    const before = await count.textContent()
    await page.keyboard.press('ArrowRight')
    await settled(page)
    await expect(count).not.toHaveText(before ?? '')
  }
  return { problems: problems.map((problem) => `${size.name}: ${problem}`), kinds }
}

// Runs in the page, like auditPage.
function marksPage({ phone, turn, shielded, glow, yourGlow }: MarksArgs): string[] {
  const problems: string[] = []
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect()
    return el.checkVisibility({ visibilityProperty: true }) && box.width > 1 && box.height > 1
  }
  const round = (n: number) => Math.round(n)
  const place = (box: DOMRect) =>
    `at ${round(box.left)},${round(box.top)} ${round(box.width)}x${round(box.height)}`
  const overlap = (p: DOMRect, q: DOMRect) =>
    Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 &&
    Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1

  const coins = [...document.querySelectorAll('.turn-coin[data-on]')].filter(shown)
  if (coins.length !== (turn ? 1 : 0)) {
    problems.push(`${coins.length} turn coins show, expected ${turn ? 1 : 0}`)
  }
  const others = [
    '.seat-name',
    '.your-name',
    '.seat-marks',
    '.stack-count',
    '.card',
    '.seat-front-card',
    '.pile',
    '.table-header',
    '.table-status',
  ].flatMap((selector) =>
    [...document.querySelectorAll(selector)].filter(shown).map((el) => ({ selector, el })),
  )
  for (const coin of coins) {
    const box = coin.getBoundingClientRect()
    const name = coin.parentElement?.querySelector('.seat-name, .your-name')
    if (!name) {
      problems.push(`the turn coin ${place(box)} is not beside a name`)
      continue
    }
    const n = name.getBoundingClientRect()
    if (box.left < n.right - 1 || box.top > n.bottom || box.bottom < n.top) {
      problems.push(`the turn coin ${place(box)} is not to the right of ${name.textContent}`)
    }
    for (const { selector, el } of others) {
      if (el.contains(coin)) continue
      const q = el.getBoundingClientRect()
      // A row of face-down cards scrolled out of view.
      const rows = el.closest('.blind-rows')?.getBoundingClientRect()
      if (rows && (q.top >= rows.bottom || q.bottom <= rows.top)) continue
      if (overlap(box, q))
        problems.push(`the turn coin ${place(box)} overlaps ${selector} ${place(q)}`)
    }
  }

  const badges = [...document.querySelectorAll('.shield-badge')].filter(shown)
  if (badges.length !== shielded) {
    problems.push(`${badges.length} shield badges show, expected ${shielded}`)
  }
  for (const badge of badges) {
    if (!/Shielded/.test(badge.textContent ?? '')) problems.push('a shield badge has no word')
    const word = badge.querySelector('.shield-badge-word')
    if (word && word.scrollWidth > word.clientWidth + 1) problems.push('a shield badge is cut off')
  }

  const fronts = [...document.querySelectorAll('.seat-front-card')]
  if (phone && fronts.some(shown)) problems.push('a phone shows a card in front of a seat')
  for (const card of phone ? [] : fronts.filter(shown)) {
    const want = card.closest('.your-place') ? yourGlow : glow
    if (!getComputedStyle(card).boxShadow.includes(want)) {
      problems.push(`a card in front ${place(card.getBoundingClientRect())} doesn't glow`)
    }
  }

  // Each mark's own pill sits under its text, so the text keeps its contrast on any stone.
  for (const tags of [...document.querySelectorAll('.seat-tags')].filter(shown)) {
    const { backgroundColor, fontSize } = getComputedStyle(tags)
    const alpha = Number(/rgba?\([^)]*?([\d.]+)\)$/.exec(backgroundColor)?.[1] ?? 1)
    if (!backgroundColor.startsWith('rgb') || alpha < 0.5) {
      problems.push(`seat marks "${tags.textContent}" have no dark pill (${backgroundColor})`)
    }
    if (Number.parseFloat(fontSize) < 11) problems.push(`seat marks are ${fontSize}`)
  }
  if (document.querySelector('.table-frame')?.textContent?.match(/\bHost\b/)) {
    problems.push('the table names the host')
  }
  return problems
}

export interface MarksArgs {
  phone: boolean
  // Somebody's turn is on, so one coin shows.
  turn: boolean
  shielded: number
  glow: string
  yourGlow: string
}

// A phone's layouts: under 600px across, or on its side.
export const phoneLayout = (size: Size) =>
  size.width < 600 || (size.width > size.height && size.height <= 500)

// The gold coin by the name of whoever's turn it is clears everything, the shield badge shows under
// each shielded name, and the cards in front show only on a computer, glowing.
export async function seatMarks(
  page: Page,
  size: Size,
  marks: Omit<MarksArgs, 'phone' | 'glow' | 'yourGlow'>,
): Promise<string[]> {
  const problems = await page.evaluate(marksPage, {
    ...marks,
    phone: phoneLayout(size),
    glow: GLOW,
    yourGlow: SHIELD_GLOW,
  })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page, like auditPage.
function catsPage({ kitties }: { kitties: number }): string[] {
  const problems: string[] = []
  const cats = [...document.querySelectorAll('.cat-icon')]
  if (cats.length !== kitties) problems.push(`${cats.length} cats show, expected ${kitties}`)
  for (const cat of cats) {
    const name = cat.closest<HTMLElement>('.seat-name')
    if (!name) {
      problems.push('a cat stands beside no name')
      continue
    }
    const c = cat.getBoundingClientRect()
    const n = name.getBoundingClientRect()
    const text = document.createRange()
    text.selectNodeContents(name)
    text.setStartAfter(cat)
    const t = text.getBoundingClientRect()
    if (c.width < 14 || c.height < 14) {
      problems.push(`${name.textContent}'s cat is ${c.width}x${c.height}`)
    }
    if (c.left < n.left - 1 || c.right > Math.min(n.right, t.left) + 1) {
      problems.push(`${name.textContent}'s cat isn't whole, left of the name`)
    }
    if (name.scrollWidth > name.clientWidth) {
      problems.push(`${name.textContent} is cut off beside its cat`)
    }
  }
  return problems
}

// Every kitty has its cat, with the whole name after it.
export async function catsByNames(page: Page, size: Size, kitties: number): Promise<string[]> {
  const problems = await page.evaluate(catsPage, { kitties })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page, like auditPage.
function chatPage(): string[] {
  const problems: string[] = []
  const shown = (el: Element) => {
    const box = el.getBoundingClientRect()
    return el.checkVisibility() && box.width > 1 && box.height > 1
  }
  const round = (n: number) => Math.round(n)
  const place = (box: DOMRect) =>
    `at ${round(box.left)},${round(box.top)} ${round(box.width)}x${round(box.height)}`
  const chat = document.querySelector('.chat-button')
  if (!chat || !shown(chat)) return ['no chat button']
  const l = chat.getBoundingClientRect()
  const parts = [
    '.hand > .card',
    '.hand-detail > .card',
    '.hand-empty',
    '.your-seat',
    '.play-status > *',
    '.button',
    '.seat',
    '.pile',
    '.lobby-seats li',
  ]
  for (const selector of parts) {
    for (const el of [...document.querySelectorAll(selector)].filter(shown)) {
      let q = el.getBoundingClientRect()
      // A hand too big for its row scrolls, and the row hides the cards scrolled past its ends.
      const row = el.parentElement
      if (row?.matches('.hand') && getComputedStyle(row).overflowX !== 'visible') {
        const r = row.getBoundingClientRect()
        const left = Math.max(q.left, r.left)
        q = new DOMRect(left, q.top, Math.max(0, Math.min(q.right, r.right) - left), q.height)
      }
      const x = Math.min(l.right, q.right) - Math.max(l.left, q.left)
      const y = Math.min(l.bottom, q.bottom) - Math.max(l.top, q.top)
      if (x > 1 && y > 1)
        problems.push(`the chat button ${place(l)} overlaps ${selector} ${place(q)}`)
    }
  }
  if (window.innerHeight - l.bottom > 16 || window.innerWidth - l.right > 16) {
    problems.push(`the chat button ${place(l)} is not at the screen's bottom right`)
  }
  return problems
}

// The chat's button sits at the screen's bottom right and covers nothing: no card of your hand,
// enlarged, raised or dragged, no name and no button. A lobby taller than the screen is held to it
// at its end.
export async function chatClear(page: Page, size: Size): Promise<string[]> {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const problems = await page.evaluate(chatPage)
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page, like auditPage.
function statusPage(): string[] {
  const problems: string[] = []
  const round = (n: number) => Math.round(n)
  const status = document.querySelector('.play-status')!.getBoundingClientRect()
  const [draw, discard] = [...document.querySelectorAll('.pile')].map((pile) =>
    pile.getBoundingClientRect(),
  )
  const gap = status.top - Math.max(draw.bottom, discard.bottom)
  if (gap < 0 || gap > 16) problems.push(`the status starts ${round(gap)}px under the piles`)
  const off = (status.left + status.right) / 2 - (draw.left + discard.right) / 2
  if (Math.abs(off) > 2) problems.push(`the status is ${round(off)}px off the piles`)
  return problems
}

// On a computer whose turn it is, with its time, stands right under the two piles.
export async function statusUnderPiles(page: Page, size: Size): Promise<string[]> {
  const problems = await page.evaluate(statusPage)
  return problems.map((problem) => `${size.name}: ${problem}`)
}

// Runs in the page, like auditPage. A flying card carries the same sheet as a card at rest, scaled to
// its width, so none of its words change as it leaves or lands (cards.spec.ts compares the sizes).
function flightPage(): { flying: number; problems: string[] } {
  const problems: string[] = []
  const faces = [...document.querySelectorAll<HTMLElement>('.motion-face')]
  const read = (card: HTMLElement) =>
    ['.card-sheet', '.card-name', '.card-text', '.card-rarity'].map((selector) => {
      const el = card.querySelector<HTMLElement>(selector)!
      const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = el
      const { fontSize } = getComputedStyle(el)
      return `${selector} ${[offsetLeft, offsetTop, offsetWidth, offsetHeight, fontSize].join()}`
    })
  for (const face of faces) {
    const still = face.cloneNode(true) as HTMLElement
    still.classList.remove('motion-face')
    still.removeAttribute('style')
    Object.assign(still.style, { position: 'fixed', top: '0', left: '0', visibility: 'hidden' })
    still.style.setProperty('--w', '58px')
    document.querySelector('.table-surface')!.append(still)
    const [now, rest] = [read(face), read(still)]
    still.remove()
    for (const [i, part] of now.entries()) {
      if (part !== rest[i]) problems.push(`${face.dataset.kind} flies with ${part}, not ${rest[i]}`)
    }
  }
  return { flying: faces.length, problems }
}

export async function flightText(page: Page, size: Size) {
  const { flying, problems } = await page.evaluate(flightPage)
  return { flying, problems: problems.map((problem) => `${size.name}: ${problem}`) }
}

// Runs in the page, like auditPage.
function circlePage({ inset }: { inset: number }): string[] {
  const problems: string[] = []
  const middle = (box: DOMRect) => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
  const boxOf = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
  const table = boxOf('.table-surface')
  const hand = middle(boxOf('.table-hand'))
  const slots = [...document.querySelectorAll<HTMLElement>('.seat-slot[data-seat-index]')].sort(
    (a, b) => Number(a.dataset.seatIndex) - Number(b.dataset.seatIndex),
  )
  const fans = slots.map((slot) => ({
    fan: middle(slot.querySelector('.fan')!.getBoundingClientRect()),
    seat: slot.querySelector('.seat')!.getBoundingClientRect(),
    turn: Number.parseFloat(getComputedStyle(slot.querySelector('.fan-cards')!).rotate),
    name: slot.querySelector('.seat-name')?.textContent,
  }))
  const top = Math.min(...fans.map(({ fan }) => fan.y))
  const across = (table.left + table.right) / 2
  const around = { x: across, y: (Math.min(top, hand.y - 200) + hand.y) / 2 }
  if (Math.abs(hand.x - across) > 2) problems.push('your hand is not in the middle')
  let last = 0
  for (const [i, { fan, seat, turn, name }] of fans.entries()) {
    const angle = ((Math.atan2(around.x - fan.x, fan.y - around.y) * 180) / Math.PI + 360) % 360
    if (angle <= last) problems.push(`${name} breaks the clockwise circle at ${Math.round(angle)}`)
    last = angle
    const want = (360 / (fans.length + 1)) * (i + 1)
    if (Math.abs(turn - want) > 8) problems.push(`${name}'s hand is turned ${turn}, not ${want}`)
    // By the whole seat, since a card in front of one moves its fan aside.
    const mirror = middle(fans[fans.length - 1 - i].seat)
    const place = middle(seat)
    if (Math.abs(place.x + mirror.x - 2 * across) > 2 || Math.abs(place.y - mirror.y) > 2)
      problems.push(`${name} has no mirror image across the table`)
    const edge = Math.min(seat.left - table.left, table.right - seat.right)
    if (edge < inset) problems.push(`${name} sits ${Math.round(edge)}px from the screen's edge`)
  }
  return problems
}

// On a computer the hands sit on one circle round the piles, a step apart, each turned to the
// middle and in from the screen's edges.
export async function circle(page: Page, size: Size): Promise<string[]> {
  const inset = size.width >= 1280 ? 100 : 10
  const problems = await page.evaluate(circlePage, { inset })
  return problems.map((problem) => `${size.name}: ${problem}`)
}
