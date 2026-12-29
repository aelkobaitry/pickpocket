import type { Place } from './places.ts'
import { ARC_PX, EASE_OUT_POINTS } from './tokens.ts'

interface Size {
  w: number
  h: number
}

// A card drawn at `base` size, moved so its middle sits on the place, turned and scaled to fit it.
export function transformAt(place: Place, base: Size, lift = 0, grow = 1): string {
  const x = place.x - base.w / 2
  const y = place.y - base.h / 2 - lift
  const scale = (place.w / base.w) * grow
  return `translate(${round(x)}px, ${round(y)}px) rotate(${round(place.rot)}deg) scale(${round(scale, 4)})`
}

// Each flight is sampled into many linear keyframes along one curve and one easing, so the card
// never slows to a stop between two keyframes (per-keyframe easing paused it at every one).
const SAMPLES = 24

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

// A move from one place to another, arcing `arc` px above the straight line at its middle.
function leg(from: Place, to: Place, arc: number, swell: number, ease: (t: number) => number) {
  return (t: number, base: Size): string => {
    const p = ease(t)
    const bow = 4 * p * (1 - p)
    const at: Place = {
      x: lerp(from.x, to.x, p),
      y: lerp(from.y, to.y, p),
      w: lerp(from.w, to.w, p),
      h: lerp(from.h, to.h, p),
      rot: lerp(from.rot, to.rot, p),
    }
    return transformAt(at, base, arc * bow, 1 + (swell - 1) * bow)
  }
}

function sample(
  parts: { share: number; at: (t: number, base: Size) => string }[],
  base: Size,
): Keyframe[] {
  const total = parts.reduce((sum, part) => sum + part.share, 0)
  const frames: Keyframe[] = []
  let start = 0
  for (const part of parts) {
    const n = Math.max(2, Math.round((SAMPLES * part.share) / total))
    for (let i = frames.length === 0 ? 0 : 1; i <= n; i++) {
      frames.push({
        offset: (start + (part.share * i) / n) / total,
        transform: part.at(i / n, base),
      })
    }
    start += part.share
  }
  frames[frames.length - 1].offset = 1
  return frames
}

const easeOut = cubicBezier(EASE_OUT_POINTS)
const easeInOut = cubicBezier([0.42, 0, 0.58, 1])

// From one place to another on a slight arc, swelling a little at the top of it.
export function travelFrames(from: Place, to: Place, base: Size): Keyframe[] {
  return sample([{ share: 1, at: leg(from, to, ARC_PX, 1.08, easeOut) }], base)
}

// A played card: up to the middle, a beat there with a slight swell, then down to where it lands.
export function playFrames(
  from: Place,
  center: Place,
  to: Place,
  base: Size,
  [lift, show, land]: [number, number, number],
): Keyframe[] {
  return sample(
    [
      { share: lift, at: leg(from, center, ARC_PX, 1, easeOut) },
      { share: show, at: leg(center, center, 0, 1.03, easeInOut) },
      { share: land, at: leg(center, to, ARC_PX / 2, 1, easeOut) },
    ],
    base,
  )
}

// A card taken from you: up from your hand, still while you read it, then away to its new player.
export function lostFrames(
  from: Place,
  shown: Place,
  to: Place,
  base: Size,
  [lift, show, move]: [number, number, number],
): Keyframe[] {
  return sample(
    [
      { share: lift, at: leg(from, shown, ARC_PX, 1, easeOut) },
      { share: show, at: leg(shown, shown, 0, 1, easeInOut) },
      { share: move, at: leg(shown, to, ARC_PX, 1, easeOut) },
    ],
    base,
  )
}

export interface Coin {
  size: number
  delay: number
  duration: number
  frames: Keyframe[]
}

// Coins thrown up from the winner's hand, each with its own height, side and spin. They rise fast and
// fall past where they started. The spread is by number, not chance, so every burst is the same.
export function coinBurst(reach = 1, count = 18): Coin[] {
  return Array.from({ length: count }, (_, i): Coin => {
    const side = ((i * 7) % count) / (count - 1) - 0.5
    const up = (250 + ((i * 83) % 190)) * reach
    const frames = Array.from({ length: SAMPLES + 1 }, (_, s): Keyframe => {
      const t = s / SAMPLES
      const y = 190 * reach * t * t - up * 4.2 * t * (1 - t)
      const spin = Math.cos(t * Math.PI * (4 + (i % 3)) + i)
      return {
        offset: t,
        opacity: round(t > 0.86 ? (1 - t) / 0.14 : 1),
        transform: `translate(${round(side * 400 * reach * t)}px, ${round(y)}px) rotate(${round(side * 260 * t)}deg) scaleX(${round(spin)})`,
      }
    })
    return {
      size: 15 + ((i * 5) % 11),
      delay: (i % 6) * 34,
      duration: 1350 + ((i * 61) % 420),
      frames,
    }
  })
}

// For reduced motion: it fades in and out where it is shown.
export function fadeFrames(shown: Place, base: Size): Keyframe[] {
  const transform = transformAt(shown, base)
  return [
    { offset: 0, opacity: 0, transform },
    { offset: 0.12, opacity: 1, transform },
    { offset: 0.88, opacity: 1, transform },
    { offset: 1, opacity: 0, transform },
  ]
}

// The CSS cubic-bezier timing function, solved for x by Newton's method then bisection.
export function cubicBezier([x1, y1, x2, y2]: readonly [number, number, number, number]) {
  const at = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3
  const slope = (a: number, b: number, t: number) =>
    3 * a * (1 - t) ** 2 + 6 * (b - a) * t * (1 - t) + 3 * (1 - b) * t * t
  return (x: number): number => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 8; i++) {
      const d = slope(x1, x2, t)
      if (Math.abs(d) < 1e-6) break
      t -= (at(x1, x2, t) - x) / d
    }
    if (t < 0 || t > 1 || Math.abs(at(x1, x2, t) - x) > 1e-4) {
      let lo = 0
      let hi = 1
      t = x
      for (let i = 0; i < 30; i++) {
        if (at(x1, x2, t) < x) lo = t
        else hi = t
        t = (lo + hi) / 2
      }
    }
    return at(y1, y2, t)
  }
}

// A back that turns face up at `at` (0 to 1 through the flight): it narrows to an edge, then the
// face widens back out. It doesn't start before `after`, if given.
export function flipFrames(
  at: number,
  after?: number,
): { turn: Keyframe[]; back: Keyframe[]; face: Keyframe[] } {
  const edge = after === undefined ? 0.08 : Math.min(0.08, at - after)
  const mid = after === undefined ? Math.min(0.9, Math.max(0.1, at)) : at
  return {
    turn: [
      { offset: 0, transform: 'scaleX(1)' },
      { offset: mid - edge, transform: 'scaleX(1)', easing: 'ease-in' },
      { offset: mid, transform: 'scaleX(0)', easing: 'ease-out' },
      { offset: mid + edge, transform: 'scaleX(1)' },
      { offset: 1, transform: 'scaleX(1)' },
    ],
    back: [
      { offset: 0, opacity: 1 },
      { offset: mid, opacity: 1 },
      { offset: mid, opacity: 0 },
      { offset: 1, opacity: 0 },
    ],
    face: [
      { offset: 0, opacity: 0 },
      { offset: mid, opacity: 0 },
      { offset: mid, opacity: 1 },
      { offset: 1, opacity: 1 },
    ],
  }
}

function round(n: number, digits = 2): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}
