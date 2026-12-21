import type { Place } from './places.ts'
import { ARC_PX, EASE_OUT } from './tokens.ts'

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

const halfway = (a: Place, b: Place): Place => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  w: (a.w + b.w) / 2,
  h: (a.h + b.h) / 2,
  rot: (a.rot + b.rot) / 2,
})

// From one place to another on a slight arc, swelling a little at the top of it.
export function travelFrames(from: Place, to: Place, base: Size): Keyframe[] {
  return [
    { offset: 0, transform: transformAt(from, base), easing: EASE_OUT },
    {
      offset: 0.5,
      transform: transformAt(halfway(from, to), base, ARC_PX, 1.08),
      easing: EASE_OUT,
    },
    { offset: 1, transform: transformAt(to, base) },
  ]
}

// A played card: up to the middle, a beat there with a slight swell, then down to where it lands.
export function playFrames(
  from: Place,
  center: Place,
  to: Place,
  base: Size,
  [lift, show, land]: [number, number, number],
): Keyframe[] {
  const total = lift + show + land
  const up = lift / total
  const down = (lift + show) / total
  return [
    { offset: 0, transform: transformAt(from, base), easing: EASE_OUT },
    {
      offset: up / 2,
      transform: transformAt(halfway(from, center), base, ARC_PX),
      easing: EASE_OUT,
    },
    { offset: up, transform: transformAt(center, base), easing: 'ease-in-out' },
    {
      offset: (up + down) / 2,
      transform: transformAt(center, base, 0, 1.03),
      easing: 'ease-in-out',
    },
    { offset: down, transform: transformAt(center, base), easing: EASE_OUT },
    { offset: (down + 1) / 2, transform: transformAt(halfway(center, to), base, ARC_PX / 2) },
    { offset: 1, transform: transformAt(to, base) },
  ]
}

// A back that turns face up at `at` (0 to 1 through the flight): it narrows to an edge, then the
// face widens back out.
export function flipFrames(at: number): { turn: Keyframe[]; back: Keyframe[]; face: Keyframe[] } {
  const mid = Math.min(0.9, Math.max(0.1, at))
  const edge = 0.08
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
