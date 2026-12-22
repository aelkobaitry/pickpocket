import { expect, test } from 'vitest'
import { cubicBezier, playFrames, travelFrames } from './frames.ts'

const from = { x: 40, y: 600, w: 60, h: 84, rot: 0 }
const to = { x: 300, y: 120, w: 60, h: 84, rot: 10 }
const base = { w: 60, h: 84 }

const xy = (frame: Keyframe) => {
  const [, x, y] = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(frame.transform as string)!
  return [Number(x), Number(y)]
}

// Distance per unit of time between neighbouring keyframes.
function speeds(frames: Keyframe[]) {
  return frames.slice(1).map((frame, i) => {
    const [x0, y0] = xy(frames[i])
    const [x1, y1] = xy(frame)
    return Math.hypot(x1 - x0, y1 - y0) / ((frame.offset as number) - (frames[i].offset as number))
  })
}

test('the CSS ease-out curve starts fast and settles', () => {
  const ease = cubicBezier([0.2, 0.8, 0.2, 1])
  expect(ease(0)).toBe(0)
  expect(ease(1)).toBe(1)
  expect(ease(0.5)).toBeGreaterThan(0.8)
})

test('a card in flight only slows down, with no stop on the way', () => {
  const frames = travelFrames(from, to, base)
  expect(frames[0].offset).toBe(0)
  expect(frames.at(-1)!.offset).toBe(1)
  expect(frames.every((frame) => frame.easing === undefined)).toBe(true)
  const v = speeds(frames)
  for (let i = 1; i < v.length; i++) expect(v[i]).toBeLessThanOrEqual(v[i - 1] * 1.05)
  expect(xy(frames.at(-1)!)).toEqual([to.x - 30, to.y - 42])
})

test('a played card slows only into the middle and into its pile, never on the way', () => {
  const center = { x: 180, y: 360, w: 120, h: 168, rot: 0 }
  const frames = playFrames(from, center, to, center, [520, 700, 380])
  const v = speeds(frames)
  const ends = frames.slice(1).map((frame) => frame.offset as number)
  const legs = [
    [0, 520 / 1600],
    [1220 / 1600, 1],
  ]
  for (const [start, end] of legs) {
    const leg = v.filter((_, i) => ends[i] > start + 1e-9 && ends[i] <= end + 1e-9)
    expect(leg.length).toBeGreaterThan(3)
    for (let i = 1; i < leg.length; i++) expect(leg[i]).toBeLessThanOrEqual(leg[i - 1] * 1.05)
  }
})
