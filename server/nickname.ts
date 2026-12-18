export const NICKNAME_MAX = 16

export function normalizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 256) return null
  const nickname = raw.normalize('NFC').trim()
  const length = [...nickname].length
  if (length < 1 || length > NICKNAME_MAX || /\p{C}/u.test(nickname)) return null
  return nickname
}
