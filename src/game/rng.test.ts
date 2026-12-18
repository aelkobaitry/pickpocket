import { next, nextInt, pickSome, seedFrom, shuffle } from './rng'

test('the same seed gives the same sequence', () => {
  const a = next(seedFrom(42))
  const b = next(seedFrom(42))
  expect(a).toEqual(b)
  expect(next(a[1])[0]).toBe(next(b[1])[0])
})

test('values stay in [0, 1)', () => {
  let s = seedFrom(7)
  for (let i = 0; i < 10_000; i++) {
    let v: number
    ;[v, s] = next(s)
    expect(v).toBeGreaterThanOrEqual(0)
    expect(v).toBeLessThan(1)
  }
})

test('nextInt covers every value and rejects bad bounds', () => {
  let s = seedFrom(1)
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
  const [out] = shuffle(items, seedFrom(3))
  expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  expect([...out].sort((a, b) => a - b)).toEqual(items)
})

test('pickSome takes at most what exists', () => {
  expect(pickSome([1, 2], 5, seedFrom(9))[0]).toHaveLength(2)
  expect(pickSome([1, 2, 3], 2, seedFrom(9))[0]).toHaveLength(2)
  expect(pickSome([1, 2, 3], -1, seedFrom(9))[0]).toHaveLength(0)
})
