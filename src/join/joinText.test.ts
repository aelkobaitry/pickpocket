import { ApiError } from '../live/index.js'
import type { RoomSummary } from '../live/index.js'
import { joinErrorText, leaveErrorText, nicknameProblem, roomLabel, watchOnly } from './joinText'

describe('nicknameProblem', () => {
  test.each([
    ['Fox', null],
    ['  Fox  ', null],
    ['🦊'.repeat(16), null],
    ['', 'Type a nickname first.'],
    ['   ', 'Type a nickname first.'],
    ['a'.repeat(17), 'Nicknames can be at most 16 characters. That one has 17.'],
    ['Fo\u200bx', 'Nicknames can’t contain hidden or control characters.'],
  ])('%j', (raw, problem) => {
    expect(nicknameProblem(raw)).toBe(problem)
  })
})

describe('joinErrorText', () => {
  test.each([
    [new ApiError(400, 'bad-nickname'), /can’t be used/],
    [new ApiError(409, 'nickname-taken'), /already called Fox/],
    [new ApiError(409, 'room-full'), /room is full/],
    [new ApiError(404, 'room-not-open'), /^That room just closed\.$/],
    [new ApiError(409, 'too-many-rooms'), /^20 rooms are open/],
    [new ApiError(503, 'busy'), /busy/],
    [new ApiError(500, 'server-error'), /went wrong/],
    [new ApiError(502, 'unknown'), /Can’t reach the table/],
    [new TypeError('Failed to fetch'), /Can’t reach the table/],
  ])('%s', (error, text) => {
    expect(joinErrorText(error, 'Fox')).toMatch(text)
  })

  test('leave errors', () => {
    expect(leaveErrorText(new ApiError(503, 'busy'))).toMatch(/busy/)
    expect(leaveErrorText(new TypeError('Failed to fetch'))).toMatch(/can’t be reached/)
  })
})

describe('a room in the list', () => {
  const room = (seats: number, playing = false): RoomSummary => ({
    code: 'KTRWM',
    name: 'Fox’s room',
    host: 'Owl',
    seats,
    playing,
  })

  test.each([
    [room(5), 'Join Fox’s room, host Owl, 5 of 6 seats taken'],
    [room(6), 'Watch Fox’s room, host Owl, 6 of 6 seats taken'],
    // A free seat in a running game is only taken when it ends.
    [room(3, true), 'Watch Fox’s room, host Owl, 3 of 6 seats taken, a game is on'],
  ])('%j', (summary, label) => {
    expect(roomLabel(summary)).toBe(label)
    expect(watchOnly(summary)).toBe(label.startsWith('Watch'))
  })
})
