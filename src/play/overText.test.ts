import type { PlayerView } from '../game/index.js'
import { describeLobby } from '../lobby/lobbyText.ts'
import type { PersonView, RoomView, Status } from '../live/index.js'
import { fakeGame, fakeView } from '../test/fakeRoom'
import { nextGameSummary, ordinal, resultSummary, standings } from './overText.ts'
import type { StandingRow } from './overText.ts'

const names = { fox: 'Fox', owl: 'Owl', cat: 'Cat', elk: 'Elk' }
const ids = Object.keys(names)
const namesIn = (row: StandingRow) => row.seats.map((seat) => seat.name).join(', ')

function over(
  you: string | null,
  winners: string[],
  finishOrder: string[][],
  tie = false,
): PlayerView {
  return fakeGame(ids, you, { phase: { kind: 'over', winners, tie }, finishOrder })
}

test('ordinals', () => {
  expect([1, 2, 3, 4, 8, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
    '1st',
    '2nd',
    '3rd',
    '4th',
    '8th',
    '11th',
    '12th',
    '13th',
    '21st',
    '22nd',
  ])
})

test('standings put the winner first, then the last out, with a group out together sharing a place', () => {
  const game = over(null, ['cat'], [['owl', 'elk'], ['fox']])
  expect(standings(game)).toEqual([
    { place: 1, seats: ['cat'], won: true },
    { place: 2, seats: ['fox'], won: false },
    { place: 3, seats: ['owl', 'elk'], won: false },
  ])
})

test('in a tie the last group out are the winners, listed once', () => {
  const game = over(null, ['fox', 'cat'], [['elk'], ['owl'], ['fox', 'cat']], true)
  expect(standings(game)).toEqual([
    { place: 1, seats: ['fox', 'cat'], won: true },
    { place: 3, seats: ['owl'], won: false },
    { place: 4, seats: ['elk'], won: false },
  ])
})

test('everyone out at once all share first place', () => {
  const game = over(null, ids, [ids], true)
  expect(standings(game)).toEqual([{ place: 1, seats: ids, won: true }])
  expect(resultSummary(game, names)?.rows.map((row) => row.place)).toEqual(['Tied 1st'])
})

test('no standings or result while the game runs', () => {
  const game = fakeGame(ids, 'fox')
  expect(standings(game)).toEqual([])
  expect(resultSummary(game, names)).toBeNull()
})

test('the winner reads that they won, with nothing more about their place', () => {
  const result = resultSummary(over('cat', ['cat'], [['owl'], ['elk'], ['fox']]), names)
  expect(result?.headline).toBe('You won the game.')
  expect(result?.yours).toBeNull()
  expect(result?.rows.map((r) => [r.place, namesIn(r), r.won, r.you])).toEqual([
    ['1st', 'You', true, true],
    ['2nd', 'Fox', false, false],
    ['3rd', 'Elk', false, false],
    ['4th', 'Owl', false, false],
  ])
})

test('someone else reads who won and their own place', () => {
  const result = resultSummary(over('fox', ['cat'], [['owl', 'elk'], ['fox']]), names)
  expect(result?.headline).toBe('Cat won the game.')
  expect(result?.yours).toBe('You finished 2nd.')
  expect(result?.rows.map((r) => `${r.place} ${namesIn(r)}`)).toEqual([
    '1st Cat',
    '2nd You',
    'Tied 3rd Owl, Elk',
  ])
})

test('going out together reads as a tie for that place', () => {
  const result = resultSummary(over('elk', ['cat'], [['owl', 'elk'], ['fox']]), names)
  expect(result?.yours).toBe('You tied for 3rd with Owl.')
  expect(result?.rows.at(-1)?.seats.map((seat) => seat.name)).toEqual(['You', 'Owl'])
})

test('a tie for the win names everyone in it', () => {
  const tie = (you: string | null) =>
    resultSummary(
      over(
        you,
        ['fox', 'cat'],
        [
          ['elk', 'owl'],
          ['fox', 'cat'],
        ],
        true,
      ),
      names,
    )
  expect(tie(null)?.headline).toBe('Fox and Cat tied for the win.')
  expect(tie('cat')?.headline).toBe('You and Fox tied for the win.')
  expect(tie('cat')?.yours).toBeNull()
  expect(tie('owl')?.yours).toBe('You tied for 3rd with Elk.')
  expect(tie(null)?.rows.map((r) => r.place)).toEqual(['Tied 1st', 'Tied 3rd'])
})

test('someone watching gets the result with no place of their own', () => {
  const result = resultSummary(over(null, ['cat'], [['owl', 'elk'], ['fox']]), names)
  expect(result?.yours).toBeNull()
  expect(result?.rows.some((r) => r.you)).toBe(false)
})

function person(id: string, status: Status = 'seated'): PersonView {
  return { id, nickname: id.toUpperCase(), status, isHost: false, away: false }
}

function next(people: PersonView[], me: string, game: PlayerView) {
  const you = people.find((p) => p.id === me)!
  const view: RoomView = fakeView({
    room: {
      ...fakeView().room,
      people,
      hostId: people.find((p) => p.status === 'seated')?.id ?? null,
      gameNumber: 1,
      seatNames: null,
    },
    you: { id: you.id, nickname: you.nickname, status: you.status },
    game,
  })
  return nextGameSummary(describeLobby(view, view.you!), view.you!, game)
}

describe('the next game', () => {
  const ended = (you: string | null) => over(you, ['cat'], [['owl'], ['elk'], ['fox']])
  const four = ['fox', 'owl', 'cat', 'elk'].map((id) => person(id))

  test('the host is told nothing to wait for; a player is told who is', () => {
    expect(next(four, 'fox', ended('fox'))).toEqual({
      seated: 'Seated for the next game: you, OWL, CAT and ELK.',
      note: null,
      wait: null,
    })
    expect(next(four, 'cat', ended('cat')).wait).toBe('Waiting for FOX to go back to the lobby.')
  })

  test('someone who joined after the end has a seat in the next game', () => {
    const people = [...four, person('yak')]
    const summary = next(people, 'yak', ended(null))
    expect(summary.note).toBe('You have a seat in the next game.')
    expect(summary.seated).toBe('5 seated for the next game.')
  })

  test('more than four seated reads as a count, saying when you are one of them', () => {
    const people = [...four, person('yak')]
    expect(next(people, 'fox', ended('fox')).seated).toBe(
      '5 seated for the next game, including you.',
    )
    expect(next([...people, person('emu', 'watching')], 'emu', ended(null)).seated).toBe(
      '5 seated for the next game.',
    )
    expect(next(four, 'fox', ended('fox')).seated).toBe(
      'Seated for the next game: you, OWL, CAT and ELK.',
    )
  })

  test('someone waiting or watching is told so', () => {
    expect(next([...four, person('yak', 'waiting')], 'yak', ended(null)).note).toBe(
      'You’re in line for a seat in the next game.',
    )
    expect(next([...four, person('yak', 'watching')], 'yak', ended(null)).note).toBe(
      'You’re watching. You’ll get a seat if one frees up.',
    )
  })

  test('with nobody seated, there is nobody to wait for', () => {
    expect(next([person('yak', 'watching')], 'yak', ended(null))).toEqual({
      seated: 'Nobody is seated for the next game yet.',
      note: 'You’re watching. You’ll get a seat if one frees up.',
      wait: 'Waiting for someone to take a seat.',
    })
  })
})
