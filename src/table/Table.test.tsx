import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { fakeGame } from '../test/fakeRoom'
import type { PlayedView, PlayerView } from '../game/index.js'
import { Table } from './Table'
import { seatingFor } from './seating'
import type { SeatingInput } from './seating'

const IDS = ['a', 'b', 'c', 'd']
const NAMES = { a: 'Fox', b: 'Owl', c: 'Cat', d: 'Elk' }

function renderTable(game: PlayerView, input: SeatingInput, note?: ReactNode) {
  return render(<Table game={game} seating={seatingFor(game, input)} note={note} />)
}

const seatNames = () =>
  [...document.querySelectorAll('.seat-slot .seat')].map((seat) => seat.getAttribute('aria-label'))

test('a player sees the others around the table, the piles and their own hand', () => {
  const game = fakeGame(IDS, 'c', {
    discard: [
      { id: 'c51', kind: 'giant-shield' },
      { id: 'c50', kind: 'burgle' },
    ],
    drawCount: 17,
  })
  game.seats[0].shielded = true
  game.seats[1] = { ...game.seats[1], away: true }
  game.seats[3] = { ...game.seats[3], out: true, cardCount: 0 }
  renderTable(game, { names: NAMES })

  expect(document.querySelectorAll('.seat-slot')).toHaveLength(3)
  expect(seatNames().sort()).toEqual(
    ['Elk, 0 cards, Out', 'Fox, 8 cards, Their turn, Giant Shield', 'Owl, 7 cards, Away'].sort(),
  )
  expect(screen.getByRole('img', { name: 'Draw pile, 17 cards' })).toBeInTheDocument()
  expect(
    screen.getByRole('button', {
      name: 'Discard pile, 2 cards, Giant Shield on top: look through it',
    }),
  ).toBeEnabled()

  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(within(hand).getAllByRole('button')).toHaveLength(7)
  expect(screen.getByRole('group', { name: 'Cat, 7 cards, You' })).toHaveTextContent('Cat7 cards')
})

test('a kitty has a cat by its name, and a person has none', () => {
  const game = fakeGame(IDS, 'c')
  render(
    <Table
      game={game}
      seating={seatingFor(game, { names: NAMES, kitties: ['b'] })}
      targets={{ ids: ['a', 'b'], busy: false, pick() {} }}
    />,
  )
  const owl = screen.getByRole('group', { name: 'Owl, 7 cards, Kitty' })
  // The seat's label already says it, so the cat itself is only for the eye.
  expect(owl.querySelector('.seat-name > .cat-icon')).toHaveAttribute('aria-hidden', 'true')
  expect(owl.querySelector('.seat-tags')).toBeNull()
  expect(within(owl).getByRole('button', { name: 'Owl, 7 cards, Kitty' })).toBeEnabled()
  expect(document.querySelectorAll('.cat-icon')).toHaveLength(1)
})

test('the table names no host: that belongs to the lobby', () => {
  const game = fakeGame(IDS, 'c')
  renderTable(game, { names: NAMES })
  expect(document.querySelector('.table-frame')).not.toHaveTextContent(/host/i)
  expect(seatNames().join()).not.toMatch(/host/i)
})

test('your shield shows as a gold badge on your line too', () => {
  const game = fakeGame(IDS, 'c')
  game.seats[2] = { ...game.seats[2], shielded: true }
  renderTable(game, { names: NAMES })
  const you = document.querySelector('.your-seat')!
  expect(you.querySelector('.shield-badge')).toHaveTextContent('Shielded')
  expect(you).toHaveTextContent(/^Cat7 cardsShielded$/)
})

test('a Giant Shield lies face up in front of the seat it protects, yours included', () => {
  const game = fakeGame(IDS, 'c')
  const shield = (...ids: string[]) => ids.map((id) => ({ id, kind: 'giant-shield' }))
  game.seats[0] = { ...game.seats[0], shielded: true, inFront: shield('c60', 'c62') }
  game.seats[2] = { ...game.seats[2], shielded: true, inFront: shield('c61') }
  renderTable(game, { names: NAMES })
  const fox = screen.getByRole('group', { name: 'Fox, 8 cards, Their turn, Giant Shield' })
  expect(fox).toHaveAttribute('data-front', 'true')
  expect(fox.style.getPropertyValue('--front-n')).toBe('2')
  const theirs = fox.querySelector('.seat-cards > .seat-front > .seat-front-card')
  expect(theirs).toHaveAttribute('data-effect', 'shield')
  expect(theirs).toHaveAttribute('data-art', 'card')
  expect(theirs).toHaveAttribute('data-face', 'up')
  // Fox sits straight across; Owl, on the right, would lay a card on the left of the fan.
  expect(fox.closest('.seat-slot')).toHaveAttribute('data-toward', 'right')
  const owl = screen.getByRole('group', { name: 'Owl, 7 cards' })
  expect(owl.closest('.seat-slot')).toHaveAttribute('data-toward', 'left')
  expect(screen.getByRole('group', { name: 'Cat, 7 cards, You, Giant Shield' })).toBeInTheDocument()
  // Yours lies beside your hand, as big as the cards in your hand; anyone else's is small.
  expect(theirs).toHaveAttribute('data-size', 'small')
  const yours = document.querySelector('.your-cards > .seat-front > .seat-front-card')
  expect(yours).toHaveAttribute('title', 'Giant Shield')
  expect(yours).toHaveAttribute('data-size', 'normal')
  for (const card of document.querySelectorAll('.hand > .card')) {
    expect(card).toHaveAttribute('data-size', 'normal')
  }
  expect(yours!.closest('[aria-hidden="true"]')).not.toBeNull()
  expect(
    document.querySelector<HTMLElement>('.your-place')!.style.getPropertyValue('--front-n'),
  ).toBe('1')
  expect(document.querySelectorAll('.seat-front-card')).toHaveLength(3)
  expect(owl).not.toHaveAttribute('data-front')
  expect(owl.style.getPropertyValue('--front-n')).toBe('')
})

test('the seats run clockwise from the one after yours', () => {
  renderTable(fakeGame(IDS, 'c'), { names: NAMES })
  const order = [...document.querySelectorAll<HTMLElement>('.seat-slot')]
    .sort((x, y) => Number(x.dataset.seatIndex) - Number(y.dataset.seatIndex))
    .map((slot) => slot.querySelector('.seat-name')!.textContent)
  expect(order).toEqual(['Elk', 'Fox', 'Owl'])
})

test('your turn is marked on your own seat line', () => {
  renderTable(fakeGame(IDS, 'a'), { names: NAMES })
  const mine = screen.getByRole('group', { name: 'Fox, 8 cards, Your turn, You' })
  expect(mine).toHaveAttribute('data-turn', 'true')
})

test('a player who is out has no cards to show', () => {
  const game = fakeGame(IDS, 'b', { hand: [] })
  game.seats[1] = { ...game.seats[1], out: true, cardCount: 0 }
  renderTable(game, { names: NAMES })
  expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  expect(screen.getByText('You’re out of cards.')).toBeInTheDocument()
})

test('someone not playing sees every seat with card backs and no hand', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f']
  renderTable(fakeGame(ids, null), { names: {}, left: ['f'] }, <p>You’re watching.</p>)
  expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  // A watcher can look through the discard pile too; this one is still empty.
  expect(screen.getByRole('button')).toHaveAccessibleName('Discard pile, 0 cards')
  expect(screen.getByRole('button')).toHaveAttribute('aria-disabled', 'true')
  expect(document.querySelectorAll('.seat-slot')).toHaveLength(5)
  expect(document.querySelectorAll('.seat')).toHaveLength(6)
  expect(document.querySelectorAll('.card-face')).toHaveLength(0)
  expect(screen.getByRole('group', { name: 'Player, 8 cards, Their turn' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Player, 7 cards, Left' })).toBeInTheDocument()
  expect(screen.getByText('You’re watching.')).toBeInTheDocument()
})

test('the hand a card is aimed at is marked, yours too, until a Decoy Trap cancels it', () => {
  const marked = () => [
    ...[...document.querySelectorAll('.seat[data-hit]')].map((s) => s.getAttribute('data-seat-id')),
    ...(document.querySelector('.your-place[data-hit]') ? ['you'] : []),
  ]
  const at = (target: string, alibis: PlayedView[] = []) =>
    fakeGame(IDS, 'c', {
      phase: {
        kind: 'window',
        played: { seat: 'a', card: { id: 'p', kind: 'burgle' }, target },
        alibis,
        deadline: 7000,
      },
    })
  const { unmount } = renderTable(at('b'), { names: NAMES })
  expect(marked()).toEqual(['b'])
  expect(document.querySelector('.hit-aura')).not.toHaveAttribute('data-on')
  unmount()
  const { rerender } = renderTable(at('c'), { names: NAMES })
  expect(marked()).toEqual(['you'])
  expect(document.querySelector('.hit-aura')).toHaveAttribute('data-on')
  const cancelled = at('c', [{ seat: 'c', card: { id: 'x', kind: 'decoy-trap' } }])
  rerender(<Table game={cancelled} seating={seatingFor(cancelled, { names: NAMES })} />)
  expect(marked()).toEqual([])
  expect(document.querySelector('.hit-aura')).not.toHaveAttribute('data-on')
})
