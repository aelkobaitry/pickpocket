import { expect, test } from 'vitest'
import type { ChatMessage } from '../live/index.js'
import { chatItems } from './chatItems'

const lines = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ key: `${from + i}`, parts: ['.'] }))
const said = (n: number, game: number, line: number): ChatMessage => ({
  n,
  by: 'p1',
  name: 'Owl',
  game,
  line,
  text: '.',
})
const order = (...args: Parameters<typeof chatItems>) => chatItems(...args).map((item) => item.key)

test('a message stands after the lines there were when it was said', () => {
  expect(order(lines(0, 3), [said(1, 2, 0), said(2, 2, 2), said(3, 2, 2)], 2)).toEqual([
    'said 1',
    'line 0',
    'line 1',
    'said 2',
    'said 3',
    'line 2',
    'line 3',
  ])
})

test('what was said before this game stands over it, whatever game it was', () => {
  // In game 1 with 30 lines, then in the lobby after it.
  expect(order(lines(0, 1), [said(4, 1, 30), said(5, 1, 0), said(6, 2, 1)], 2)).toEqual([
    'said 4',
    'said 5',
    'line 0',
    'said 6',
    'line 1',
  ])
})

test('a message newer than the lines here waits for none of them', () => {
  expect(order(lines(5, 6), [said(1, 1, 9)], 1)).toEqual(['line 5', 'line 6', 'said 1'])
  expect(order([], [said(1, 1, 9), said(2, 1, 0)], 1)).toEqual(['said 1', 'said 2'])
})
