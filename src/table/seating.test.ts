import { fakeGame } from '../test/fakeRoom'
import { ringPlaces, seatTags, seatingFor, towardPiles, turnText } from './seating'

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
    turn: { seat: 'b', bonusPlays: 0 },
  })
  game.seats[1].shielded = true
  game.seats[2].away = true
  game.seats[3] = { ...game.seats[3], out: true, cardCount: 0, away: true }
  const seating = seatingFor(game, { names: { a: 'Fox' }, left: ['d'] })
  const [b, c, d] = seating.opponents
  expect(seating.you).toMatchObject({ name: 'Fox', count: 8, you: true, turn: false })
  expect(b).toMatchObject({ name: 'Player', count: 7, turn: true, shielded: true })
  expect(c).toMatchObject({ away: true, left: false })
  expect(d).toMatchObject({ count: 0, out: true, left: true })
  expect(seating.turn?.id).toBe('b')
  expect(seatTags(b)).toEqual(['Their turn', 'Giant Shield'])
  expect(seatTags(c)).toEqual(['Away'])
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

test('a kitty is marked from the room, ahead of its other marks', () => {
  const game = fakeGame(['a', 'b', 'c'], 'a', { turn: { seat: 'b', bonusPlays: 0 } })
  const [b, c] = seatingFor(game, { names: NAMES, kitties: ['b'] }).opponents
  expect(seatTags(b)).toEqual(['Kitty', 'Their turn'])
  expect(c.kitty).toBe(false)
  expect(seatTags(c)).toEqual([])
})

test('the turn line names whose turn it is', () => {
  const game = fakeGame(['a', 'b', 'c'], 'a')
  expect(turnText(game, seatingFor(game, { names: NAMES }))).toBe('Your turn')
  const twice = { ...game, turn: { seat: 'a', bonusPlays: 1 } }
  expect(turnText(twice, seatingFor(twice, { names: NAMES }))).toBe('Your turn · up to 2 plays')
  const more = { ...twice, phase: { kind: 'play' as const, deadline: 1, optional: true as const } }
  expect(turnText(more, seatingFor(more, { names: NAMES }))).toBe('Your turn · up to 2 more plays')
  const last = { ...more, turn: { seat: 'a', bonusPlays: 0 } }
  expect(turnText(last, seatingFor(last, { names: NAMES }))).toBe('Your turn · one more play')
  const theirs = { ...game, turn: { seat: 'c', bonusPlays: 1 } }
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

const sides = (opponents: number) =>
  ringPlaces(opponents)
    .map((place) => place.side[0].toUpperCase())
    .join('')

test('seats spread evenly around the table for every player count', () => {
  expect(sides(1)).toBe('T')
  expect(sides(2)).toBe('LR')
  expect(sides(3)).toBe('LTR')
  expect(sides(4)).toBe('LTTR')
  expect(sides(5)).toBe('LLTRR')
  expect(sides(6)).toBe('LLTTRR')
  expect(sides(7)).toBe('LLTTTRR')
})

test('with two players the other sits straight across', () => {
  expect(ringPlaces(1)).toEqual([{ side: 'top', at: 0.5 }])
})

test('cards laid down go on the side of the fan nearer the piles', () => {
  const toward = (opponents: number) => ringPlaces(opponents).map(towardPiles)
  expect(toward(1)).toEqual(['right'])
  expect(toward(3)).toEqual(['right', 'right', 'left'])
  expect(toward(4)).toEqual(['right', 'right', 'left', 'left'])
  expect(toward(5)).toEqual(['right', 'right', 'right', 'left', 'left'])
})

test('three players sit upper left and upper right', () => {
  expect(ringPlaces(2)).toEqual([
    { side: 'left', at: 0.25 },
    { side: 'right', at: 0.25 },
  ])
})

test('each side runs clockwise: up the left, across the top, down the right', () => {
  for (let opponents = 1; opponents <= 7; opponents++) {
    const places = ringPlaces(opponents)
    const left = places.filter((p) => p.side === 'left').map((p) => p.at)
    const top = places.filter((p) => p.side === 'top').map((p) => p.at)
    const right = places.filter((p) => p.side === 'right').map((p) => p.at)
    expect(left).toEqual([...left].sort((a, b) => b - a))
    expect(top).toEqual([...top].sort((a, b) => a - b))
    expect(right).toEqual([...right].sort((a, b) => a - b))
    // Mirror images: the table looks the same from both sides.
    expect(left.length).toBe(right.length)
    for (const at of [...left, ...top, ...right]) {
      expect(at).toBeGreaterThan(0)
      expect(at).toBeLessThan(1)
    }
  }
})

test('eight players put the corner seats in the top row', () => {
  expect(ringPlaces(7).map((p) => p.at)).toEqual([0.854, 0.5, 0.146, 0.5, 0.854, 0.5, 0.854])
})

test('seat tags name a skipped turn, No Retreat and extra turns', () => {
  expect(seatTags({ skipNext: true })).toEqual(['Skips turn'])
  expect(seatTags({ noDraw: true })).toEqual(['No Retreat'])
  expect(seatTags({ extraTurns: 1 })).toEqual(['Extra turn'])
  expect(seatTags({ extraTurns: 2 })).toEqual(['2 extra turns'])
})
