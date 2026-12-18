import { describe, expect, it } from 'vitest'
import { normalizeNickname } from './nickname.js'

describe('normalizeNickname', () => {
  it('trims and keeps 1-16 code points', () => {
    expect(normalizeNickname('  Ace  ')).toBe('Ace')
    expect(normalizeNickname('a')).toBe('a')
    expect(normalizeNickname('x'.repeat(16))).toBe('x'.repeat(16))
    expect(normalizeNickname('🂡'.repeat(16))).toBe('🂡'.repeat(16))
  })

  it('refuses empty, long and non-string nicknames', () => {
    expect(normalizeNickname('')).toBeNull()
    expect(normalizeNickname('   ')).toBeNull()
    expect(normalizeNickname('x'.repeat(17))).toBeNull()
    expect(normalizeNickname('🂡'.repeat(17))).toBeNull()
    expect(normalizeNickname(42)).toBeNull()
    expect(normalizeNickname(undefined)).toBeNull()
  })

  it('normalizes to NFC before counting', () => {
    const decomposed = 'e\u0301'.repeat(16)
    expect(normalizeNickname(decomposed)).toBe('\u00e9'.repeat(16))
  })

  it('refuses control, format and unassigned characters', () => {
    expect(normalizeNickname('a\tb')).toBeNull()
    expect(normalizeNickname('a\u200bb')).toBeNull()
    expect(normalizeNickname('a\u202eb')).toBeNull()
    expect(normalizeNickname('a\u0378b')).toBeNull()
  })
})
