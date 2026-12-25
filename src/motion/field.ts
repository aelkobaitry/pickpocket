import { boxesOf, cardRects, seatSelector, turnOver } from './places.ts'
import { cornersOf, domeOf } from './dome.ts'
import type { Dome, Pt, Rect } from './dome.ts'

// One mirror in the wall, drawn round its own middle.
export interface Mirror {
  x: number
  y: number
  // Its outline, and the half of it that catches the light.
  shape: string
  shine: string
  fade: number
  tone: number
  // From 0 to 1: how far from the front it is, and its place from one foot to the other.
  back: number
  across: number
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

// How bright it is from the front (0) to between the feet (1).
export const FADE = [
  [0, 1],
  [0.3, 0.86],
  [0.62, 0.42],
  [0.86, 0.12],
  [1, 0],
] as const
// How far past its box the light may reach.
export const SPILL = 60

// A force field as MotionLayer draws it: `box` is on screen, the rest is inside that box.
export interface Field {
  box: Box
  // From the front to between the feet; the light fades along it.
  front: Pt
  foot: Pt
  // Radius of the soft glow.
  soft: number
  inside: string
  glow: string
  wall: string
  edge: string
  strike: string
  // The bright edge in short pieces, so it can wrap back from the front.
  rim: { d: string; back: number; fade: number }[]
  mirrors: Mirror[]
  // Names, badges and counts it stays behind, and everything but them as one path.
  words: Box[]
  clear: string
}

// Card backs on a computer; everything drawn on the wall scales with the cards.
const SEAT_CARD = 38
export const SEAT = {
  wall: 16,
  rim: 3,
  mirror: 19,
  rows: [0, 11, 12, 21],
  beside: 19,
  ahead: 20,
  soft: 7,
}
export const HAND = {
  wall: 24,
  rim: 4.2,
  mirror: 34,
  rows: [0, 17, 18.5, 34],
  beside: 0,
  ahead: 0,
  soft: 11,
}
// Kept free at each side of a hand that fills the screen, for the wall.
const EDGE = 4
const AHEAD = { least: 10, most: 38 }
// What can stand over your hand or beside it, and the room left under each. The log is a strip with room of its
// own under its words.
const OVER_HAND = [
  { is: '.table-status, .play-status > *, .pile', gap: 7 },
  { is: '.event-log', gap: 0 },
  { is: '.your-cards > .seat-front > .card', gap: 0 },
]

// The field over a player now, or null when their cards aren't on screen.
export function fieldOver(scope: ParentNode, seat: string, you: string | null): Field | null {
  const mine = seat === you
  const box = mine ? scope.querySelector('.your-place') : scope.querySelector(seatSelector(seat))
  if (!box) return null
  const cards = mine ? yourCards(box) : cardRects(box, '.fan-cards > .card')
  if (cards.length === 0) return null
  const face = mine ? 0 : turnOver(box.querySelector('.fan-cards'))
  // On a computer the Giant Shield lies beside the fan, and the field takes it in.
  const laid = mine ? [] : cardRects(box, '.seat-front > .card')
  const words = boxesOf(
    mine ? scope : box,
    mine ? '.your-seat' : '.seat-name, .turn-coin[data-on], .seat-marks > *, .stack-count',
  )
  const scale = mine ? 1 : Math.min(1.1, Math.max(0.6, cards[0].w / SEAT_CARD))
  const size = mine
    ? { ...HAND, ...roomRound(scope, cards) }
    : { ...SEAT, beside: roomBeside(cards, words, SEAT.beside * scale), ahead: SEAT.ahead * scale }
  return drawField([...cards, ...laid], face, size, scale, words)
}

// A long hand scrolls inside its box, so only the part of it on show counts.
function yourCards(place: Element): Rect[] {
  const cards = cardRects(place, '.player-hand .hand > .card')
  if (cards.length === 0) return cards
  const hand = place.querySelector('.player-hand')!.getBoundingClientRect()
  const from = hand.left + EDGE
  const to = hand.right - EDGE
  return cards
    .filter((c) => c.x + c.w / 2 > from && c.x - c.w / 2 < to)
    .map((c) => {
      const left = Math.max(from, c.x - c.w / 2)
      const right = Math.min(to, c.x + c.w / 2)
      return { ...c, x: (left + right) / 2, w: right - left }
    })
}

// How far your field may reach: to the screen's edge or whatever is beside your hand, and up to
// whatever stands over it.
function roomRound(scope: ParentNode, cards: Rect[]): { beside: number; ahead: number } {
  const { left, right, top, bottom } = extent(cards.flatMap(cornersOf))
  let side = Math.min(left, window.innerWidth - right)
  let above = 0
  for (const { is, gap } of OVER_HAND) {
    for (const b of boxesOf(scope, is)) {
      if (b.bottom > (top + bottom) / 2) {
        if (b.left >= right) side = Math.min(side, b.left - right)
        if (b.right <= left) side = Math.min(side, left - b.right)
      } else if (b.right > left && b.left < right) above = Math.max(above, b.bottom + gap)
    }
  }
  return {
    beside: Math.max(3, Math.min((bottom - top) * 0.62, side - 3)),
    ahead: Math.max(AHEAD.least, Math.min(AHEAD.most, top - above)),
  }
}

// Room beside a seat's cards. On a phone on its side the name stands right next to them, and the
// field stops short of it.
function roomBeside(cards: Rect[], words: DOMRect[], most: number): number {
  const { right, top, bottom } = extent(cards.flatMap(cornersOf))
  const next = words.filter((b) => b.left >= right && b.top < bottom && b.bottom > top)
  return Math.max(5, Math.min(most, ...next.map((b) => b.left - right - 1)))
}

function extent(points: readonly Pt[]) {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  }
}

export function drawField(
  cards: readonly Rect[],
  face: number,
  size: typeof SEAT,
  scale: number,
  words: readonly DOMRect[] = [],
): Field {
  const cx = cards.reduce((sum, c) => sum + c.x, 0) / cards.length
  const cy = cards.reduce((sum, c) => sum + c.y, 0) / cards.length
  const turn = (by: number, [x, y]: Pt): Pt => {
    const a = (by * Math.PI) / 180
    return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]
  }
  const dome = domeOf(
    cards.map((c) => {
      const [x, y] = turn(-face, [c.x - cx, c.y - cy])
      return { ...c, x, y, rot: c.rot - face }
    }),
    size,
  )
  const onScreen = (p: Pt): Pt => {
    const [x, y] = turn(face, p)
    return [x + cx, y + cy]
  }
  const { left, right, top, bottom } = extent(curve(dome, 0).map(onScreen))
  const box = { x: left, y: top, w: right - left, h: bottom - top }
  const place = (p: Pt): Pt => {
    const [x, y] = onScreen(p)
    return [x - box.x, y - box.y]
  }
  const path = (pts: Pt[]) => pathOf(pts.map(place))
  const band = (outer: number, inner: number, from = -1, to = 1, steps = 96) =>
    path([...curve(dome, outer, from, to, steps), ...curve(dome, inner, from, to, steps).reverse()])
  const k = scale
  const rim = size.rim * k

  const front = place(dome.at(0))
  const foot = place([dome.mid, dome.foot])
  const bright = ([x, y]: Pt) => {
    const along = [foot[0] - front[0], foot[1] - front[1]]
    const at = ((x - front[0]) * along[0] + (y - front[1]) * along[1]) / Math.hypot(...along) ** 2
    const next = FADE.findIndex(([stop]) => stop >= at)
    if (next <= 0) return next === 0 ? 1 : 0
    const [[a, from], [b, to]] = [FADE[next - 1], FADE[next]]
    return round(from + ((to - from) * (at - a)) / (b - a))
  }
  const behind = apart(
    words.map((b) => ({
      x: b.left - box.x - 2,
      y: b.top - box.y,
      w: b.width + 4,
      h: b.height,
    })),
  )
  const all = { x: -SPILL, y: -SPILL, w: box.w + 2 * SPILL, h: box.h + 2 * SPILL }

  const pieces = Math.max(12, Math.round(dome.length / 9))
  return {
    box,
    front,
    foot,
    soft: size.soft * k,
    inside: path(curve(dome, 0)),
    glow: band(-4 * k, size.wall * k * 0.7),
    wall: band(0, size.wall * k),
    edge: band(-rim * 1.1, rim * 1.1 + 0.4),
    strike: strikeOf(dome, k, size.wall).map(path).join(''),
    rim: Array.from({ length: pieces }, (_, i) => {
      const from = -1 + (2 * i) / pieces
      const to = -1 + (2 * (i + 1)) / pieces
      return {
        d: band(-rim * 0.5, rim * 0.5 + 0.4, from, to, 4),
        back: Math.abs((from + to) / 2),
        fade: bright(place(dome.at((from + to) / 2))),
      }
    }),
    mirrors: mirrorsOf(dome, size, k, place, bright),
    words: behind,
    clear: [all, ...behind].map(boxPath).join(''),
  }
}

// Boxes that overlap become one, since a path would fill where two holes cross.
function apart(boxes: Box[]): Box[] {
  const out: Box[] = []
  for (let box of boxes) {
    for (let i = 0; i < out.length;) {
      const other = out[i]
      if (
        box.x < other.x + other.w &&
        other.x < box.x + box.w &&
        box.y < other.y + other.h &&
        other.y < box.y + box.h
      ) {
        const x = Math.min(box.x, other.x)
        const y = Math.min(box.y, other.y)
        const w = Math.max(box.x + box.w, other.x + other.w) - x
        const h = Math.max(box.y + box.h, other.y + other.h) - y
        box = { x, y, w, h }
        out.splice(i, 1)
        i = 0
      } else i++
    }
    out.push(box)
  }
  return out
}

function boxPath({ x, y, w, h }: Box): string {
  const r = Math.min(12, h / 2, w / 2)
  const [a, b] = [round(w - 2 * r), round(h - 2 * r)]
  const c = round(r)
  return `M${round(x + r)} ${round(y)}h${a}a${c} ${c} 0 0 1 ${c} ${c}v${b}a${c} ${c} 0 0 1 -${c} ${c}h-${a}a${c} ${c} 0 0 1 -${c} -${c}v-${b}a${c} ${c} 0 0 1 ${c} -${c}z`
}

function mirrorsOf(
  dome: Dome,
  { rows, mirror }: typeof SEAT,
  k: number,
  place: (p: Pt) => Pt,
  bright: (p: Pt) => number,
): Mirror[] {
  const mirrors: Mirror[] = []
  const count = Math.round(dome.length / (mirror * k)) | 1
  const gap = 1.6 / dome.length
  for (const row of [0, 1]) {
    const near = rows[row * 2] * k
    const far = rows[row * 2 + 1] * k
    for (let i = 0; i < count; i++) {
      const from = -1 + (2 * (i + row / 2)) / count + gap
      const to = Math.min(1, -1 + (2 * (i + 1 + row / 2)) / count - gap)
      if (to <= from) continue
      const corners = [
        dome.at(from, near),
        dome.at(to, near),
        dome.at(to, far),
        dome.at(from, far),
      ].map(place)
      const x = corners.reduce((sum, p) => sum + p[0], 0) / 4
      const y = corners.reduce((sum, p) => sum + p[1], 0) / 4
      const [a, b, c, d] = corners.map(([px, py]): Pt => [px - x, py - y])
      const middle = (from + to) / 2
      mirrors.push({
        x: round(x),
        y: round(y),
        shape: pathOf([a, b, c, d]),
        shine: pathOf(i % 2 === 0 ? [a, b, d] : [a, b, c]),
        fade: bright([x, y]) * (row === 0 ? 1 : 0.5),
        // Neighbours tilt differently, so they catch different amounts of light.
        tone: 0.42 + 0.3 * (((i * 7 + row * 3) % 10) / 10),
        back: Math.abs(middle),
        across: (middle + 1) / 2,
      })
    }
  }
  return mirrors
}

// The flash at the very front as the field goes up: two lenses, one in the other.
function strikeOf(dome: Dome, k: number, wall: number): Pt[][] {
  const [x, y] = dome.at(0)
  return [1, 0.7].map((part) => {
    const wide = dome.half * 0.55 * part
    const high = wall * k * 0.4 * part
    const bow = wide ** 2 / (2.4 * dome.half)
    const lens = Array.from({ length: 25 }, (_, i): Pt => {
      const u = -1 + i / 12
      return [x + wide * u, y + bow * u * u - high * (1 - u * u)]
    })
    const back = lens.map(([px, py], i): Pt => {
      const u = -1 + i / 12
      return [px, py + 2 * high * (1 - u * u)]
    })
    return [...lens, ...back.reverse()]
  })
}

function curve(dome: Dome, inward: number, from = -1, to = 1, steps = 96): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) =>
    dome.at(from + ((to - from) * i) / steps, inward),
  )
}

function pathOf(points: readonly Pt[]): string {
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${round(x)} ${round(y)}`).join('')}Z`
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}
