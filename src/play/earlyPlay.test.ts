import type { LogEntry, PlayerView } from '../game/index.js'
import { UNCONFIRMED_AT, motionSteps } from '../motion/index.ts'
import { fakeGame } from '../test/fakeRoom'
import { withEarlyPlay } from './earlyPlay'

const IDS = ['fox', 'owl', 'cat']
const TURN: LogEntry = { at: 5, type: 'turn', seat: 'fox', drew: true }
const BURGLE = { id: 'c2', kind: 'burgle' }

const start = () => fakeGame(IDS, 'fox', { log: [TURN] })

// What the server sends after taking the play, with anything else it logged at the same moment.
function answered(game: PlayerView, early: PlayerView, more: LogEntry[] = []): PlayerView {
  const play = early.log.at(-1)!
  return { ...early, log: [...game.log, { ...play, at: 9 }, ...more] }
}

test('the card leaves your hand for the discard pile, and the log says who played it at whom', () => {
  const game = start()
  const early = withEarlyPlay(game, { type: 'play', cardId: 'c2', target: 'owl' })
  expect(early.hand!.map((c) => c.id)).not.toContain('c2')
  expect(early.seats[0].cardCount).toBe(game.seats[0].cardCount - 1)
  expect(early.discard[0]).toEqual(BURGLE)
  expect(early.log.at(-1)).toEqual({
    at: UNCONFIRMED_AT,
    type: 'play',
    seat: 'fox',
    card: BURGLE,
    target: 'owl',
  })
  expect(game.hand!.map((c) => c.id)).toContain('c2')
})

test('a Dual Wield takes both cards with it', () => {
  const game = fakeGame(IDS, 'fox', {
    hand: [{ id: 'd', kind: 'dual-wield' }, BURGLE, { id: 'x', kind: 'burn' }],
  })
  const early = withEarlyPlay(game, { type: 'play', cardId: 'c2', target: 'owl', with: 'd' })
  expect(early.hand!.map((c) => c.id)).toEqual(['x'])
  expect(early.discard.slice(0, 2).map((c) => c.id)).toEqual(['c2', 'd'])
  expect(early.log.at(-1)).toMatchObject({ with: { id: 'd' } })
})

test('a card that is not in your hand changes nothing', () => {
  const game = start()
  expect(withEarlyPlay(game, { type: 'play', cardId: 'gone' })).toBe(game)
  expect(withEarlyPlay(game, { type: 'play', cardId: 'c2', with: 'gone' })).toBe(game)
})

test('the card flies once: as you play it, and not again when the server answers', () => {
  const game = start()
  const early = withEarlyPlay(game, { type: 'play', cardId: 'c2', target: 'owl' })
  expect(motionSteps(game, early)).toMatchObject([{ kind: 'play', flight: { fromCard: 'c2' } }])
  expect(motionSteps(early, answered(game, early))).toEqual([])
})

test('what the card did moves once the server has said it', () => {
  const game = start()
  const early = withEarlyPlay(game, { type: 'play', cardId: 'c2', target: 'owl' })
  const took: LogEntry = { at: 9, type: 'took', seat: 'fox', from: 'owl', count: 2 }
  expect(motionSteps(early, answered(game, early, [took]))).toMatchObject([
    { kind: 'move', flights: [{}, {}] },
  ])
})

test('a different card played for you when your time ran out is not taken for yours', () => {
  const game = start()
  const early = withEarlyPlay(game, { type: 'play', cardId: 'c2', target: 'owl' })
  const other = withEarlyPlay(game, { type: 'play', cardId: 'c1' })
  expect(motionSteps(early, answered(game, other))).toEqual([])
})
