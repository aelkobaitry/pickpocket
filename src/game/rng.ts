export type RngState = number

export function seedFrom(seed: number): RngState {
  return seed >>> 0
}

// mulberry32: small, fast and good enough for shuffling cards.
export function next(state: RngState): [number, RngState] {
  const s = (state + 0x6d2b79f5) >>> 0
  let t = s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296
  return [value, s]
}

export function nextInt(state: RngState, maxExclusive: number): [number, RngState] {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError(`maxExclusive must be a positive integer, got ${maxExclusive}`)
  }
  const [value, after] = next(state)
  return [Math.floor(value * maxExclusive), after]
}

export function shuffle<T>(items: readonly T[], state: RngState): [T[], RngState] {
  const out = items.slice()
  let s = state
  for (let i = out.length - 1; i > 0; i--) {
    let j: number
    ;[j, s] = nextInt(s, i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return [out, s]
}

export function pickSome<T>(items: readonly T[], count: number, state: RngState): [T[], RngState] {
  const [shuffled, after] = shuffle(items, state)
  return [shuffled.slice(0, Math.max(0, Math.min(count, items.length))), after]
}
