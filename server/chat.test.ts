import { describe, expect, test } from 'vitest'
import { chatTopic, cleanMessage } from './chat.js'
import { hashToken } from './token.js'

describe('cleanMessage', () => {
  test('keeps words, any script and emoji, and makes every gap one space', () => {
    expect(cleanMessage('  nice \n\n  try\t!! ')).toBe('nice try !!')
    expect(cleanMessage('أنت حرامي 👨‍👩‍👧 ❤️')).toBe('أنت حرامي 👨‍👩‍👧 ❤️')
    expect(cleanMessage('<b>hi</b> &amp;')).toBe('<b>hi</b> &amp;')
  })

  test('takes out what can’t be seen, or turns the text round', () => {
    expect(cleanMessage('a\u202eb\u200bc\u0000d\u2066ef')).toBe('abcdef')
    expect(cleanMessage('a\ud800b')).toBe('ab')
    expect(cleanMessage('a \u200b b')).toBe('a b')
  })

  test('refuses nothing, and anything but text', () => {
    for (const raw of [
      '',
      ' \n ',
      '\u200b\u2060',
      '\u200d \ufe0f',
      '\u3164',
      '\u2800 \u115f',
      null,
      undefined,
      7,
      ['hi'],
    ]) {
      expect(cleanMessage(raw)).toBeNull()
    }
  })

  test('takes 200 characters and no more, however many bytes each has', () => {
    expect(cleanMessage('é'.repeat(200))).toBe('é'.repeat(200))
    expect(cleanMessage('😀'.repeat(200))).toBe('😀'.repeat(200))
    expect(cleanMessage('a'.repeat(201))).toBeNull()
    expect(cleanMessage(' '.repeat(5000))).toBeNull()
  })
})

test('a person’s channel comes from their token and gives none of it away', () => {
  const [fox, owl] = ['fox', 'owl'].map(hashToken)
  expect(chatTopic(fox)).toBe(chatTopic(hashToken('fox')))
  expect(chatTopic(fox)).not.toBe(chatTopic(owl))
  expect(chatTopic(fox)).toMatch(/^chat:[\w-]{43}$/)
  expect(chatTopic(fox)).not.toContain(fox.toString('base64url'))
})
