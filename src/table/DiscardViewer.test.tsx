import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import type { Card, PlayerView } from '../game/index.js'
import { fakeGame } from '../test/fakeRoom'
import { Table } from './Table'
import { cardLabel } from './cardLook'
import { seatingFor } from './seating'

const IDS = ['a', 'b', 'c']
const NAMES = { a: 'Fox', b: 'Owl', c: 'Cat' }
const def = (kind: string) => CARD_DEFS.find((d) => d.kind === kind)!

// Newest first, as the view sends it: a Burn on top of the three cards it burned.
const PILE: Card[] = [
  { id: 'c90', kind: 'burn' },
  { id: 'c31', kind: 'scavenge' },
  { id: 'c32', kind: 'giant-shield', art: 'full' },
  { id: 'c33', kind: 'pickpocket' },
  { id: 'c20', kind: 'burgle' },
]

function game(discard: Card[] = PILE): PlayerView {
  return fakeGame(IDS, 'c', { discard })
}

function renderTable(view: PlayerView, onPlay = vi.fn()) {
  const ui = (v: PlayerView, ready?: string[]) => (
    <Table game={v} seating={seatingFor(v, { names: NAMES })} onPlay={onPlay} ready={ready} />
  )
  const result = render(ui(view))
  return {
    ...result,
    update: (v: PlayerView, ready?: string[]) => result.rerender(ui(v, ready)),
  }
}

const pileButton = () => screen.getByRole('button', { name: /^Discard pile, / })
const viewer = () => screen.queryByRole('dialog', { name: /^Discard pile/ })
const pileCards = () =>
  within(screen.getByRole('group', { name: 'Cards in the discard pile, newest first' }))
const detail = () => document.querySelector('.discard-detail[data-shown]')

function tap(el: HTMLElement) {
  fireEvent.pointerDown(el, { pointerType: 'touch' })
  fireEvent.click(el, { detail: 1 })
}

test('the discard pile is a button that opens every card in it face up, newest first', async () => {
  const user = userEvent.setup()
  renderTable(game())
  expect(pileButton()).toHaveAccessibleName('Discard pile, 5 cards, Burn on top: look through it')
  expect(pileButton()).toHaveAttribute('aria-expanded', 'false')
  expect(viewer()).toBeNull()
  await user.click(pileButton())
  expect(viewer()).toBeInTheDocument()
  expect(viewer()).toHaveTextContent('Discard pile 5 cards')
  expect(viewer()).toHaveFocus()
  const cards = pileCards().getAllByRole('button')
  expect(cards.map((card) => card.dataset.cardId)).toEqual(PILE.map((card) => card.id))
  expect(cards.every((card) => card.dataset.face === 'up')).toBe(true)
  expect(cards[0]).toHaveAccessibleName(cardLabel('burn'))
  expect(cards[2]).toHaveAttribute('data-art', 'full')
  expect(detail()).toBeNull()
})

test('the table under the open viewer can be neither pressed nor focused', async () => {
  const user = userEvent.setup()
  const onPlay = vi.fn()
  renderTable(game(), onPlay)
  await user.click(pileButton())
  expect(document.querySelector('.table-frame')).toHaveAttribute('inert')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(document.querySelector('.table-frame')).not.toHaveAttribute('inert')
})

test('a mouse shows a card larger with its text on hover', async () => {
  const user = userEvent.setup()
  renderTable(game())
  await user.click(pileButton())
  await user.hover(pileCards().getByRole('button', { name: cardLabel('scavenge') }))
  expect(detail()).toHaveAttribute('data-card-kind', 'scavenge')
  expect(detail()).toHaveTextContent(def('scavenge').text)
  expect(detail()).not.toHaveAttribute('data-picked')
  await user.hover(pileCards().getByRole('button', { name: cardLabel('burgle') }))
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
  fireEvent.pointerOver(document.querySelector<HTMLElement>('.discard-cards')!, {
    pointerType: 'mouse',
  })
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
  // The last one stays, so nothing comes and goes as the pointer crosses the pile's edge.
  await user.unhover(pileCards().getByRole('button', { name: cardLabel('burgle') }))
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
})

test('a mouse click on a card does nothing more than pointing at it', async () => {
  const user = userEvent.setup()
  renderTable(game())
  await user.click(pileButton())
  const card = pileCards().getByRole('button', { name: cardLabel('scavenge') })
  await user.click(card)
  expect(detail()).toHaveAttribute('data-card-kind', 'scavenge')
  expect(detail()).not.toHaveAttribute('data-picked')
  expect(card).toHaveAttribute('aria-pressed', 'false')
  await user.hover(pileCards().getByRole('button', { name: cardLabel('burgle') }))
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
})

test('the enlarged card’s place is there before any card is in it', async () => {
  const user = userEvent.setup()
  renderTable(game())
  await user.click(pileButton())
  const place = document.querySelector('.discard-detail')!
  expect(place.querySelector('.card')).toHaveAttribute('data-size', 'large')
  await user.hover(pileCards().getByRole('button', { name: cardLabel('burn') }))
  expect(document.querySelector('.discard-detail')).toBe(place)
  expect(place.querySelector('.card')).toHaveAttribute('data-size', 'large')
})

test('the keyboard still picks a card to enlarge', async () => {
  const user = userEvent.setup()
  renderTable(game())
  await user.click(pileButton())
  // A card the mouse passed over earlier gives way to the one picked.
  fireEvent.pointerOver(pileCards().getByRole('button', { name: cardLabel('giant-shield') }), {
    pointerType: 'mouse',
  })
  expect(detail()).toHaveAttribute('data-card-kind', 'giant-shield')
  const card = pileCards().getByRole('button', { name: cardLabel('burn') })
  act(() => card.focus())
  await user.keyboard('{Enter}')
  expect(detail()).toHaveAttribute('data-card-kind', 'burn')
  expect(card).toHaveAttribute('aria-pressed', 'true')
})

test('a tap enlarges a card, and a tap on it again or anywhere else shrinks it', () => {
  renderTable(game())
  fireEvent.click(pileButton())
  const shield = pileCards().getByRole('button', { name: cardLabel('giant-shield') })
  fireEvent.pointerOver(shield, { pointerType: 'touch' })
  expect(detail()).toBeNull()
  tap(shield)
  expect(detail()).toHaveAttribute('data-card-kind', 'giant-shield')
  expect(detail()).toHaveAttribute('data-picked')
  expect(shield).toHaveAttribute('aria-pressed', 'true')
  tap(shield)
  expect(detail()).toBeNull()

  tap(shield)
  tap(document.querySelector<HTMLElement>('.discard-detail')!)
  expect(detail()).toBeNull()
  expect(viewer()).toBeInTheDocument()

  tap(shield)
  tap(screen.getByText(/^Newest first\./))
  expect(detail()).toBeNull()
  expect(viewer()).toBeInTheDocument()
})

test('Escape shrinks an enlarged card first, then closes the viewer and returns to the pile', async () => {
  const user = userEvent.setup()
  renderTable(game())
  await user.click(pileButton())
  tap(pileCards().getByRole('button', { name: cardLabel('burn') }))
  await user.keyboard('{Escape}')
  expect(detail()).toBeNull()
  expect(viewer()).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(viewer()).toBeNull()
  expect(pileButton()).toHaveFocus()
  expect(pileButton()).toHaveAttribute('aria-expanded', 'false')
})

test('the Close button and a tap outside the panel close it', async () => {
  const user = userEvent.setup()
  renderTable(game())
  await user.click(pileButton())
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(viewer()).toBeNull()

  await user.click(pileButton())
  await user.click(document.querySelector<HTMLElement>('.discard-viewer')!)
  expect(viewer()).toBeNull()

  // A press that starts on a card and slides off the panel is not a tap outside.
  await user.click(pileButton())
  const card = pileCards().getByRole('button', { name: cardLabel('burn') })
  await user.pointer([
    { keys: '[MouseLeft>]', target: card },
    { keys: '[/MouseLeft]', target: document.querySelector<HTMLElement>('.discard-viewer')! },
  ])
  expect(viewer()).toBeInTheDocument()
})

test('the viewer follows the game: new cards go on top and a card drawn back out leaves', async () => {
  const user = userEvent.setup()
  const { update } = renderTable(game())
  await user.click(pileButton())
  tap(pileCards().getByRole('button', { name: cardLabel('scavenge') }))
  const played: Card = { id: 'c91', kind: 'scavenge' }
  act(() => update(game([played, ...PILE.filter((card) => card.id !== 'c31')])))
  expect(
    pileCards()
      .getAllByRole('button')
      .map((card) => card.dataset.cardId),
  ).toEqual(['c91', 'c90', 'c32', 'c33', 'c20'])
  expect(detail()).toBeNull()
  expect(viewer()).toHaveTextContent('5 cards')
})

test('an empty pile cannot be opened, and a pile emptied while open says so', async () => {
  const user = userEvent.setup()
  const { update } = renderTable(game([]))
  expect(pileButton()).toHaveAccessibleName('Discard pile, 0 cards')
  expect(pileButton()).toHaveAttribute('aria-disabled', 'true')
  await user.click(pileButton())
  expect(viewer()).toBeNull()

  act(() => update(game()))
  expect(pileButton()).not.toHaveAttribute('aria-disabled')
  await user.click(pileButton())
  act(() => update(game([])))
  expect(viewer()).toHaveTextContent('The discard pile is empty.')
  expect(screen.queryByRole('group', { name: /^Cards in the discard pile/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(viewer()).toBeNull()
  expect(pileButton()).toHaveFocus()
})

test('the viewer closes when the table needs you, and returns to the pile', async () => {
  const user = userEvent.setup()
  const { update } = renderTable(game())
  await user.click(pileButton())
  act(() => update({ ...game(), drawCount: 10 }))
  expect(viewer()).toBeInTheDocument()
  act(() => update(game(), ['c7']))
  expect(viewer()).toBeNull()
  expect(pileButton()).toHaveFocus()

  await user.click(pileButton())
  act(() => update(game(), ['c7']))
  expect(viewer()).toBeInTheDocument()
  act(() => update({ ...game(), turn: { seat: 'c', bonusPlays: 0 } }))
  expect(viewer()).toBeNull()

  await user.click(pileButton())
  act(() => update({ ...game(), phase: { kind: 'over', winners: ['a'], tie: false } }))
  expect(viewer()).toBeNull()
})

test('someone watching can look through the pile too', async () => {
  const user = userEvent.setup()
  const watching = fakeGame(IDS, null, { discard: PILE })
  render(<Table game={watching} seating={seatingFor(watching, { names: NAMES })} />)
  await user.click(pileButton())
  expect(pileCards().getAllByRole('button')).toHaveLength(PILE.length)
})
