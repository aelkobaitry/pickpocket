import { randomInt } from 'node:crypto'

// No vowels and no Y, so no code spells a word. The rooms_code_letters check has the same letters.
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'
const LENGTH = 5

// pick(n) gives a whole number from 0 up to n - 1.
export function newRoomCode(
  taken: ReadonlySet<string>,
  pick: (n: number) => number = randomInt,
): string {
  for (;;) {
    const code = Array.from({ length: LENGTH }, () => LETTERS[pick(LETTERS.length)]).join('')
    if (!taken.has(code)) return code
  }
}

// Null for anything that can't be a code, whatever the case it was typed in.
export function parseRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 64) return null
  const code = raw.trim().toUpperCase()
  return code.length === LENGTH && [...code].every((c) => LETTERS.includes(c)) ? code : null
}

export function newRoomName(nickname: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((name) => name.toLowerCase()))
  const name = `${nickname}’s room`
  let free = name
  for (let n = 2; used.has(free.toLowerCase()); n++) free = `${name} ${n}`
  return free
}
