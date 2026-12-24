import { next, seedFrom } from '../../src/game/rng.js'

// Tests only: the deals, who starts and the kitties' names come out the same in every run, counted
// from the last reset, so no test passes on one hand and fails on the next. TEST_SEED tries others.
export function fixChance(): () => void {
  const seed = Number(process.env.TEST_SEED ?? 1)
  if (!Number.isInteger(seed)) throw new Error('TEST_SEED must be a whole number')
  let deals = 0
  const randomValues = crypto.getRandomValues.bind(crypto)
  crypto.getRandomValues = (array) => {
    // Only a deal's seed asks for 32-bit words. Tokens ask for bytes, and stay random.
    if (!(array instanceof Uint32Array)) return randomValues(array)
    deals += 1
    array.fill(0)
    array.set([seed, deals])
    return array
  }
  // One number for good: the database client draws too, whenever it happens to connect, so a
  // sequence would hand the kitties different names from run to run.
  const [roll] = next(seedFrom([seed, 0, 0, 0]))
  Math.random = () => roll
  return () => {
    deals = 0
  }
}
