import { fakeGame } from '../test/fakeRoom'
import { seatTags, seatingFor, turnText } from './seating'

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const NAMES = Object.fromEntries(IDS.map((id) => [id, id.toUpperCase()]))

test('you sit at the bottom and the others follow clockwise from the seat after yours', () => {
  const seating = seatingFor(fakeGame(IDS, 'd'), { names: NAMES })
  expect(seating.bottom?.id).toBe('d')
  expect(seating.you?.id).toBe('d')
  expect(seating.opponents.map((s) => s.id)).toEqual(['e', 'f', 'g', 'h', 'a', 'b', 'c'])
})

test('the last seat sees the first seat next', () => {
  const seating = seatingFor(fakeGame(['a', 'b', 'c'], 'c'), { names: NAMES })
  expect(seating.opponents.map((s) => s.name)).toEqual(['A', 'B'])
})

test('someone not playing looks from the first seat, so eight players still fit', () => {
  const seating = seatingFor(fakeGame(IDS, null), { names: NAMES })
  expect(seating.you).toBeNull()
  expect(seating.bottom?.id).toBe('a')
  expect(seating.opponents.map((s) => s.id)).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h'])
})

test('each seat carries its count and marks', () => {
  const game = fakeGame(['a', 'b', 'c', 'd'], 'a', {
    turn: { seat: 'b', playsLeft: 1 },
  })
  game.seats[1].shielded = true
  game.seats[2].away = true
  game.seats[3] = { ...game.seats[3], out: true, cardCount: 0, away: true }
  const seating = seatingFor(game, { names: { a: 'Fox' }, hostId: 'c', left: ['d'] })
  const [b, c, d] = seating.opponents
  expect(seating.you).toMatchObject({ name: 'Fox', count: 8, you: true, turn: false })
  expect(b).toMatchObject({ name: 'Player', count: 7, turn: true, shielded: true, host: false })
  expect(c).toMatchObject({ host: true, away: true, left: false })
  expect(d).toMatchObject({ count: 0, out: true, left: true })
  expect(seating.turn?.id).toBe('b')
  expect(seatTags(b)).toEqual(['Their turn', 'Watchdog'])
  expect(seatTags(c)).toEqual(['Host', 'Away'])
  expect(seatTags(d)).toEqual(['Left', 'Out'])
  expect(seatTags({ ...seating.you!, turn: true })).toEqual(['Your turn', 'You'])
})

test('a seat is marked away from the room as well as from the game', () => {
  const game = fakeGame(['a', 'b', 'c'], 'a')
  game.seats[1].away = true
  const [b, c] = seatingFor(game, { names: NAMES, away: ['c'] }).opponents
  expect(b.away).toBe(true)
  expect(c.away).toBe(true)
  expect(seatingFor(game, { names: NAMES }).opponents[1].away).toBe(false)
})

test('the turn line names whose turn it is', () => {
  const game = fakeGame(['a', 'b', 'c'], 'a')
  expect(turnText(game, seatingFor(game, { names: NAMES }))).toBe('Your turn')
  const twice = { ...game, turn: { seat: 'a', playsLeft: 2 } }
  expect(turnText(twice, seatingFor(twice, { names: NAMES }))).toBe('Your turn · 2 plays left')
  const theirs = { ...game, turn: { seat: 'c', playsLeft: 2 } }
  expect(turnText(theirs, seatingFor(theirs, { names: NAMES }))).toBe('C’s turn')
})

test('a finished game has no turn', () => {
  const game = fakeGame(['a', 'b', 'c'], 'a', {
    phase: { kind: 'over', winners: ['a'], tie: false },
  })
  const seating = seatingFor(game, { names: NAMES })
  expect(seating.turn).toBeNull()
  expect(turnText(game, seating)).toBe('Game over')
})
