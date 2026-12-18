import { describe, expect, it } from 'vitest'
import { bearerToken, hashToken, newSeed, newToken } from './token.js'

describe('tokens', () => {
  it('makes 32 random bytes as base64url', () => {
    const a = newToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Buffer.from(a, 'base64url')).toHaveLength(32)
    expect(newToken()).not.toBe(a)
  })

  it('stores a 32-byte SHA-256 of the token', () => {
    const token = newToken()
    expect(hashToken(token)).toHaveLength(32)
    expect(hashToken(token).equals(hashToken(token))).toBe(true)
    expect(hashToken(token).equals(hashToken(newToken()))).toBe(false)
  })

  it('reads a bearer header', () => {
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('Bearer abc_-1')).toBe('abc_-1')
    expect(bearerToken('bearer abc')).toBe('abc')
    expect(bearerToken('Basic abc')).toBe('')
    expect(bearerToken('Bearer a b')).toBe('')
  })

  it('makes a seed of four 32-bit words', () => {
    const seed = newSeed()
    expect(seed).toHaveLength(4)
    for (const word of seed)
      expect(Number.isInteger(word) && word >= 0 && word < 2 ** 32).toBe(true)
  })
})
