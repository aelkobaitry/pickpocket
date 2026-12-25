// The shape of a Giant Shield's force field: a half circle that stands round a player's cards with
// its front to the piles. Everything here is in the hand's own frame, where the piles are straight
// up, and in CSS px.
export type Pt = [number, number]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
  rot: number
}

export interface Dome {
  // Half its width, and how far its front stands from its feet.
  half: number
  deep: number
  mid: number
  foot: number
  // Its length along the curve, foot to foot.
  length: number
  // A point on it, from -1 at one foot over 0 at the front to 1 at the other foot. `inward` moves it
  // towards the cards, fully at the front and not at all at the feet, so the wall thins out there.
  at(t: number, inward?: number): Pt
  // How far towards the front a height is: 1 at the front, 0 at the feet.
  front(y: number): number
}

// Room between the cards and the wall.
const CLEAR = 3
const HALF_STEPS = 200
// Rounder is better, but beside a hand as wide as the screen it has to square up to clear the cards.
const MAX_POWER = 14
const SQUARE = 3.2

export function cornersOf({ x, y, w, h, rot }: Rect): Pt[] {
  const a = (rot * Math.PI) / 180
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]): Pt => {
    const dx = (sx * w) / 2
    const dy = (sy * h) / 2
    return [x + dx * Math.cos(a) - dy * Math.sin(a), y + dx * Math.sin(a) + dy * Math.cos(a)]
  })
}

export function domeOf(cards: readonly Rect[], room: { beside: number; ahead: number }): Dome {
  const points = cards.flatMap(cornersOf)
  const left = Math.min(...points.map((p) => p[0]))
  const right = Math.max(...points.map((p) => p[0]))
  const mid = (left + right) / 2
  const foot = Math.max(...points.map((p) => p[1])) + CLEAR
  const deep = foot - Math.min(...points.map((p) => p[1])) + room.ahead
  const half = (right - left) / 2 + room.beside

  // The front's extra bend, kept when the sides are squared up, so it still reads as a curve.
  let bend = 0
  let power = 2
  const height = (x: number) =>
    (deep - bend * (x / half) ** 2) * (1 - Math.min(1, Math.abs(x) / half) ** power) ** (1 / power)
  const pokes = () => points.some(([x, y]) => foot - y + CLEAR > height(x - mid))
  const fit = () => {
    for (power = 2; power < MAX_POWER && pokes();) power += 0.1
  }
  fit()
  if (power > SQUARE) {
    bend = Math.max(0, room.ahead - 2 * CLEAR)
    fit()
  }

  // Even steps along the curve, from the front to a foot.
  const fine: { p: Pt; run: number }[] = [{ p: [0, height(0)], run: 0 }]
  const FINE = 2000
  for (let i = 1; i <= FINE; i++) {
    const x = half * Math.sin(((i / FINE) * Math.PI) / 2)
    const p: Pt = [x, i === FINE ? 0 : height(x)]
    const last = fine[i - 1]
    fine.push({ p, run: last.run + Math.hypot(p[0] - last.p[0], p[1] - last.p[1]) })
  }
  const run = fine[FINE].run
  const side: Pt[] = []
  for (let i = 0, k = 0; k <= HALF_STEPS; k++) {
    const want = (run * k) / HALF_STEPS
    while (i < FINE && fine[i].run < want) i++
    const [a, b] = [fine[Math.max(0, i - 1)], fine[i]]
    const w = b.run > a.run ? (want - a.run) / (b.run - a.run) : 0
    side.push([a.p[0] + (b.p[0] - a.p[0]) * w, a.p[1] + (b.p[1] - a.p[1]) * w])
  }
  const raw = (t: number): Pt => {
    const k = Math.min(1, Math.abs(t)) * HALF_STEPS
    const a = side[Math.floor(k)]
    const b = side[Math.ceil(k)]
    const w = k - Math.floor(k)
    return [Math.sign(t) * (a[0] + (b[0] - a[0]) * w), a[1] + (b[1] - a[1]) * w]
  }
  return {
    half,
    deep,
    mid,
    foot,
    length: 2 * run,
    at(t, inward = 0) {
      const [x, y] = raw(t)
      if (inward === 0) return [mid + x, foot - y]
      const [x0, y0] = raw(Math.max(-1, t - 0.02))
      const [x1, y1] = raw(Math.min(1, t + 0.02))
      const step = Math.hypot(x1 - x0, y1 - y0) || 1
      const push = inward * Math.max(0, y / deep) ** 0.9
      return [mid + x + ((y1 - y0) / step) * push, foot - y + ((x1 - x0) / step) * push]
    },
    front: (y) => Math.max(0, Math.min(1, (foot - y) / deep)),
  }
}
