import { ApiError } from '../live/index.js'
import type { PersonView, Status } from '../live/index.js'
import { fakeView } from '../test/fakeRoom'
import { countsText, describeLobby, startErrorText, youText } from './lobbyText'

function person(n: number, status: Status = 'seated', extra: Partial<PersonView> = {}): PersonView {
  return { id: `p${n}`, nickname: `P${n}`, status, isHost: n === 0, away: false, ...extra }
}

function lobbyFor(people: PersonView[], meId = 'p0', hostId: string | null = 'p0') {
  const me = people.find((p) => p.id === meId)!
  const view = fakeView({ room: { ...fakeView().room, people, hostId } })
  return describeLobby(view, { id: me.id, nickname: me.nickname, status: me.status })
}

const seated = (count: number) => Array.from({ length: count }, (_, i) => person(i))

describe('describeLobby', () => {
  test('the host with 2 seated cannot start yet', () => {
    const lobby = lobbyFor(seated(2))
    expect(lobby.isHost).toBe(true)
    expect(lobby.canStart).toBe(false)
    expect(lobby.blocker).toBe('Needs 3 players to start, 2 seated.')
  })

  test.each([3, 8])('the host with %i seated can start', (count) => {
    const lobby = lobbyFor(seated(count))
    expect(lobby.canStart).toBe(true)
    expect(lobby.blocker).toBeNull()
  })

  test('someone else is never offered the start, whatever the count', () => {
    const lobby = lobbyFor(seated(4), 'p2')
    expect(lobby.isHost).toBe(false)
    expect(lobby.canStart).toBe(false)
    expect(lobby.host?.nickname).toBe('P0')
  })

  test('the host comes from the view, so it moves when the server says so', () => {
    const lobby = lobbyFor(seated(3), 'p1', 'p1')
    expect(lobby.isHost).toBe(true)
    expect(lobby.host?.id).toBe('p1')
  })

  test('counts only seated people as players, and waiting and watching apart', () => {
    const lobby = lobbyFor([
      ...seated(3),
      person(3, 'waiting'),
      person(4, 'watching'),
      person(5, 'watching'),
    ])
    expect(lobby.seated.map((p) => p.id)).toEqual(['p0', 'p1', 'p2'])
    expect(countsText(lobby)).toBe('3 of 8 seats taken · 1 waiting · 2 watching')
  })

  test('nobody watching', () => {
    expect(countsText(lobbyFor(seated(1)))).toBe('1 of 8 seats taken · nobody watching')
  })
})

test.each<[Status, string]>([
  ['seated', 'You’re seated as Fox.'],
  ['waiting', 'You’re Fox, in line for a seat.'],
  ['watching', 'You’re watching as Fox. You’ll get a seat if one frees up.'],
])('youText %s', (status, text) => {
  expect(youText({ id: 'fox', nickname: 'Fox', status })).toBe(text)
})

test.each([
  [new ApiError(403, 'not-host'), 'Only the host can start the game.'],
  [
    new ApiError(409, 'not-enough-players'),
    'Needs 3 players to start. Someone may have just left.',
  ],
  [new ApiError(409, 'game-running'), 'A game has already started.'],
  [new ApiError(503, 'busy'), 'The table is busy. Try starting again in a moment.'],
  [new ApiError(500, 'server-error'), 'Something went wrong at the table. Try again.'],
  [new ApiError(502, 'unknown'), 'Couldn’t start: the table can’t be reached. Try again.'],
  [new TypeError('Failed to fetch'), 'Couldn’t start: the table can’t be reached. Try again.'],
])('startErrorText %s', (error, text) => {
  expect(startErrorText(error)).toBe(text)
})
