// sfc32 with 128 bits of state, so a seed can't be brute-forced from a player's own hand.
export type RngState = readonly [number, number, number, number]

export function seedFrom(words: readonly number[]): RngState {
  if (words.length !== 4 || words.some((w) => !Number.isInteger(w))) {
    throw new RangeError('A seed is four 32-bit integers')
  }
  let state: RngState = [words[0] >>> 0, words[1] >>> 0, words[2] >>> 0, words[3] >>> 0]
  for (let i = 0; i < 12; i++) state = next(state)[1]
  return state
}

export function next(state: RngState): [number, RngState] {
  let [a, b, c, d] = state
  const t = (((a + b) | 0) + d) | 0
  d = (d + 1) | 0
  a = b ^ (b >>> 9)
  b = (c + (c << 3)) | 0
  c = (c << 21) | (c >>> 11)
  c = (c + t) | 0
  return [(t >>> 0) / 4294967296, [a >>> 0, b >>> 0, c >>> 0, d >>> 0]]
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
