import type { RngState } from './rng'
import { next, nextInt, pickSome, seedFrom, shuffle } from './rng'

const SEED = seedFrom([1, 2, 3, 4])

function take(state: RngState, n: number): number[] {
  const out: number[] = []
  let s = state
  for (let i = 0; i < n; i++) {
    let v: number
    ;[v, s] = next(s)
    out.push(v)
  }
  return out
}

test('output is pinned, so saved games keep replaying after code changes', () => {
  expect(take(SEED, 3).map((v) => Math.floor(v * 1e9))).toMatchInlineSnapshot(`
    [
      97156830,
      278524426,
      28774081,
    ]
  `)
})

test('changing any seed word changes the output', () => {
  const base = take(SEED, 5)
  for (let i = 0; i < 4; i++) {
    const words = [1, 2, 3, 4]
    words[i] += 1
    expect(take(seedFrom(words), 5)).not.toEqual(base)
  }
})

test('seeds must be four integers', () => {
  expect(() => seedFrom([1, 2, 3])).toThrow(RangeError)
  expect(() => seedFrom([1, 2, 3, 4.5])).toThrow(RangeError)
})

test('values stay in [0, 1)', () => {
  for (const v of take(seedFrom([7, 7, 7, 7]), 10_000)) {
    expect(v).toBeGreaterThanOrEqual(0)
    expect(v).toBeLessThan(1)
  }
})

test('nextInt covers every value and rejects bad bounds', () => {
  let s = SEED
  const seen = new Set<number>()
  for (let i = 0; i < 500; i++) {
    let v: number
    ;[v, s] = nextInt(s, 5)
    seen.add(v)
  }
  expect([...seen].sort()).toEqual([0, 1, 2, 3, 4])
  expect(() => nextInt(s, 0)).toThrow(RangeError)
  expect(() => nextInt(s, 2.5)).toThrow(RangeError)
})

test('shuffle keeps every item and does not touch the input', () => {
  const items = [1, 2, 3, 4, 5, 6, 7, 8]
  const [out] = shuffle(items, SEED)
  expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  expect([...out].sort((a, b) => a - b)).toEqual(items)
})

test('pickSome takes at most what exists', () => {
  expect(pickSome([1, 2], 5, SEED)[0]).toHaveLength(2)
  expect(pickSome([1, 2, 3], 2, SEED)[0]).toHaveLength(2)
  expect(pickSome([1, 2, 3], -1, SEED)[0]).toHaveLength(0)
})
