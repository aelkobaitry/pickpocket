import { describe, expect, it } from 'vitest'
import { newRoomCode, newRoomName, parseRoomCode } from './roomCode.js'

const picks = (...numbers: number[]) => {
  const left = [...numbers]
  return () => left.shift()!
}

describe('room codes', () => {
  it('are five consonants', () => {
    expect(newRoomCode(new Set(), picks(0, 1, 2, 3, 19))).toBe('BCDFZ')
    for (let i = 0; i < 20; i++) {
      expect(newRoomCode(new Set(), () => i)).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{5}$/)
    }
  })

  it('are drawn again when a room has the code already', () => {
    const pick = picks(0, 0, 0, 0, 0, 1, 1, 1, 1, 1)
    expect(newRoomCode(new Set(['BBBBB']), pick)).toBe('CCCCC')
  })

  it('are read in any case and with space around them, and nothing else is', () => {
    expect(parseRoomCode(' ktrwm\n')).toBe('KTRWM')
    for (const raw of ['', 'KTRW', 'KTRWMM', 'KTRWA', 'KTRWY', 'KTR M', 12345, null, undefined]) {
      expect(parseRoomCode(raw)).toBeNull()
    }
  })
})

describe('room names', () => {
  it('come from the nickname, with a number when the name is taken', () => {
    expect(newRoomName('Fox', [])).toBe('Fox’s room')
    expect(newRoomName('Fox', ['Owl’s room', 'Fox’s room'])).toBe('Fox’s room 2')
    expect(newRoomName('fox', ['Fox’s room', 'Fox’s room 2'])).toBe('fox’s room 3')
    expect(newRoomName('Fox', ['Fox’s room 2'])).toBe('Fox’s room')
  })
})
