import { render } from '@testing-library/react'
import type { PlayerView } from '../game/index.js'
import { Table } from '../table/Table'
import { seatingFor } from '../table/seating'
import { fakeGame } from '../test/fakeRoom'
import { TurnAura } from './TurnAura'

const IDS = ['a', 'b', 'c']
const NAMES = { a: 'Fox', b: 'Owl', c: 'Cat' }

const aura = () => document.querySelector('.turn-aura')!

function show(game: PlayerView) {
  return render(<Table game={game} seating={seatingFor(game, { names: NAMES })} />)
}

test('the table glows round its edge only while it is your turn', () => {
  const yours = fakeGame(IDS, 'a')
  const { unmount } = show(yours)
  expect(aura()).toHaveAttribute('data-on')
  expect(aura()).toHaveAttribute('aria-hidden', 'true')
  // It sits under the table's contents, so it can't cover a card or take a press.
  expect(aura().parentElement).toHaveClass('table-surface')
  expect(aura().childElementCount).toBe(0)
  unmount()

  show(fakeGame(IDS, 'b'))
  expect(aura()).not.toHaveAttribute('data-on')
})

test('someone watching never sees the glow, nor anyone once the game is over', () => {
  const { unmount } = show(fakeGame(IDS, null))
  expect(aura()).not.toHaveAttribute('data-on')
  unmount()
  show(fakeGame(IDS, 'a', { phase: { kind: 'over', winners: ['a'], tie: false } }))
  expect(aura()).not.toHaveAttribute('data-on')
})

test('optional plays keep the glow: the turn is still yours', () => {
  show(fakeGame(IDS, 'a', { phase: { kind: 'play', deadline: 5, optional: true } }))
  expect(aura()).toHaveAttribute('data-on')
})

test('under reduced motion the glow holds still', () => {
  const { rerender } = render(<TurnAura on />)
  expect(aura()).not.toHaveAttribute('data-still')
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)',
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )
  rerender(<TurnAura on key="again" />)
  expect(aura()).toHaveAttribute('data-still')
  vi.restoreAllMocks()
})
