import { ApiError } from '../live/index.js'
import type { PersonView, Status } from '../live/index.js'
import { fakeView } from '../test/fakeRoom'
import { describeTable, joinErrorText, leaveErrorText, nicknameProblem } from './joinText'
import type { PhaseView } from '../game/index.js'

function person(n: number, status: Status, extra: Partial<PersonView> = {}): PersonView {
  return { id: `p${n}`, nickname: `P${n}`, status, isHost: false, away: false, ...extra }
}

function viewWith(people: PersonView[], phase: PhaseView | null = null) {
  const game = phase ? ({ phase } as never) : null
  return fakeView({ room: { ...fakeView().room, people }, game })
}

const seated = (count: number) => Array.from({ length: count }, (_, i) => person(i, 'seated'))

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

describe('describeTable', () => {
  test('no game: seated players, onlookers and a free seat', () => {
    const table = describeTable(
      viewWith([person(1, 'seated', { isHost: true }), person(2, 'watching')]),
    )
    expect(table).toMatchObject({ gameOn: false, onlookers: 1, outcome: 'seated' })
    expect(table.players.map((p) => p.id)).toEqual(['p1'])
  })

  test('no game and 6 seated: watch', () => {
    expect(describeTable(viewWith(seated(5))).outcome).toBe('seated')
    expect(describeTable(viewWith(seated(6))).outcome).toBe('watching')
  })

  test('a finished game counts as no game', () => {
    const over: PhaseView = { kind: 'over', winners: ['p0'], tie: false }
    expect(describeTable(viewWith(seated(3), over))).toMatchObject({
      gameOn: false,
      outcome: 'seated',
    })
  })

  test('a game on: players include those who left; joiners wait while the next game has room', () => {
    const play: PhaseView = { kind: 'play', deadline: 1 }
    const people = [...seated(3), person(9, 'left'), person(10, 'waiting')]
    const table = describeTable(viewWith(people, play))
    expect(table).toMatchObject({ gameOn: true, onlookers: 1, outcome: 'waiting' })
    expect(table.players.map((p) => p.id)).toEqual(['p0', 'p1', 'p2', 'p9'])
  })

  test('a game on and seated plus waiting at 6: watch', () => {
    const play: PhaseView = { kind: 'play', deadline: 1 }
    const people = [...seated(4), person(20, 'waiting'), person(21, 'waiting')]
    expect(describeTable(viewWith(people, play)).outcome).toBe('watching')
  })
})
