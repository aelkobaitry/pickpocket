import type { PlayedView, PlayerView } from '../game/index.js'
import { withEarlyPlay } from '../play/earlyPlay'
import { fakeGame, strikeOf } from '../test/fakeRoom'
import { aimedSeats } from './aimed'

const IDS = ['a', 'b', 'c', 'd']
const DECOY: PlayedView = { seat: 'b', card: { id: 'x1', kind: 'decoy-trap' } }
const BACK: PlayedView = { seat: 'b', card: { id: 'x2', kind: 'counterattack' } }

function open(played: Partial<PlayedView>, alibis: PlayedView[] = []): PlayerView {
  return fakeGame(IDS, 'c', {
    phase: {
      kind: 'window',
      played: { seat: 'a', card: { id: 'p', kind: 'burgle' }, ...played },
      alibis,
      deadline: 7000,
    },
  })
}

test('a card at one player, and one at two', () => {
  expect(aimedSeats(open({ target: 'b' }))).toEqual(['b'])
  const combo = { card: { id: 'p', kind: 'full-combo' }, target: 'b', secondTarget: 'd' }
  expect(aimedSeats(open(combo))).toEqual(['b', 'd'])
  expect(aimedSeats(open({ ...combo, secondTarget: 'b' }))).toEqual(['b'])
})

test('a Decoy Trap clears it, a second one brings it back, and a Counterattack turns it', () => {
  expect(aimedSeats(open({ target: 'b' }, [DECOY]))).toEqual([])
  expect(aimedSeats(open({ target: 'b' }, [DECOY, { ...DECOY, seat: 'a' }]))).toEqual(['b'])
  expect(aimedSeats(open({ target: 'b' }, [BACK]))).toEqual(['a'])
})

test('a card that hits everyone, or no one, is aimed at nobody', () => {
  const tax = { card: { id: 'p', kind: 'city-tax' } }
  expect(aimedSeats(open(tax))).toEqual([])
  // Answers that leave it standing change nothing; a Counterattack aims it at whoever played it.
  expect(aimedSeats(open(tax, [DECOY, { ...DECOY, seat: 'a' }]))).toEqual([])
  expect(aimedSeats(open(tax, [BACK, DECOY]))).toEqual([])
  expect(aimedSeats(open(tax, [BACK]))).toEqual(['a'])
  expect(aimedSeats(open({ card: { id: 'p', kind: 'giant-shield' } }))).toEqual([])
  expect(aimedSeats(fakeGame(IDS, 'c'))).toEqual([])
})

test('the light stays while the card’s picks are open', () => {
  const game = open({ target: 'b' })
  if (game.phase.kind !== 'window') throw new Error()
  const { played } = game.phase
  game.phase = { kind: 'choice', played, strike: strikeOf(played), choices: [], deadline: 9 }
  expect(aimedSeats(game)).toEqual(['b'])

  // The second player of a card that takes two, while you pick from their hand.
  const pick = { seat: 'c', kind: 'blind' as const, count: 1, own: false, answered: false }
  game.phase.choices = [{ ...pick, from: 'd' }]
  expect(aimedSeats(game)).toEqual(['d'])
})

test('your own card shows it before the server has answered', () => {
  const game = fakeGame(IDS, 'a')
  const id = game.hand!.find((c) => c.kind === 'burgle')!.id
  expect(aimedSeats(withEarlyPlay(game, { type: 'play', cardId: id, target: 'd' }))).toEqual(['d'])
})
