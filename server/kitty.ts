import { randomBytes } from 'node:crypto'

export const KITTY_NAMES = ['Yoda', 'Patchie', 'Skye', 'Tumble', 'Cleo', 'Leia'] as const

// A kitty's row has no token. This stands in for its hash, since the table wants 32 unique bytes:
// a fixed mark, which no real token can be found to hash to, then random ones.
export const KITTY_MARK = Buffer.from('pickpocket-kitty')

export function kittyHash(): Uint8Array {
  return Buffer.concat([KITTY_MARK, randomBytes(32 - KITTY_MARK.length)])
}

export function isKittyHash(hash: Uint8Array | null): boolean {
  return hash !== null && KITTY_MARK.equals(hash.subarray(0, KITTY_MARK.length))
}

// roll is from 0 up to 1. Null once everyone in the room has taken every name.
export function pickKittyName(taken: readonly string[], roll: number): string | null {
  const used = new Set(taken.map((name) => name.toLowerCase()))
  const free = KITTY_NAMES.filter((name) => !used.has(name.toLowerCase()))
  return free[Math.floor(roll * free.length)] ?? null
}
