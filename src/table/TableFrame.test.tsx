import { render, screen, within } from '@testing-library/react'
import { CardStack } from './CardStack'
import { Pile } from './Pile'
import { Seat } from './Seat'
import { TableFrame } from './TableFrame'

function renderTable(opponents: number) {
  const seats = Array.from({ length: opponents }, (_, i) => (
    <Seat key={i} name={`Seat ${i}`} count={i} />
  ))
  return render(<TableFrame opponents={seats} center={<p>piles</p>} hand={<p>hand</p>} />)
}

function namesIn(container: HTMLElement, selector: string) {
  const area = container.querySelector<HTMLElement>(selector)!
  return within(area)
    .queryAllByRole('group')
    .map((seat) => seat.getAttribute('aria-label')!.split(',')[0])
}

test('three players: both opponents sit across the table', () => {
  const { container } = renderTable(2)
  expect(namesIn(container, '.seats-top')).toEqual(['Seat 0', 'Seat 1'])
  expect(namesIn(container, '.seats-left')).toEqual([])
  expect(namesIn(container, '.seats-right')).toEqual([])
})

test('eight players: seats run clockwise from your left', () => {
  const { container } = renderTable(7)
  expect(namesIn(container, '.seats-left')).toEqual(['Seat 1', 'Seat 0'])
  expect(namesIn(container, '.seats-top')).toEqual(['Seat 2', 'Seat 3', 'Seat 4'])
  expect(namesIn(container, '.seats-right')).toEqual(['Seat 5', 'Seat 6'])
  expect(screen.getByText('piles')).toBeInTheDocument()
  expect(screen.getByText('hand')).toBeInTheDocument()
})

test('the seat groups run left, top, right, so one row can line them up clockwise', () => {
  const { container } = renderTable(7)
  const ring = container.querySelector('.seats-ring')!
  expect([...ring.children].map((group) => group.className)).toEqual([
    'seats seats-left',
    'seats seats-top',
    'seats seats-right',
  ])
})

test('a seat names the player, their card count and their state', () => {
  render(<Seat name="Fox" count={1} turn host away />)
  expect(screen.getByRole('group')).toHaveAccessibleName('Fox, 1 card, Their turn, Host, Away')
})

test('stacks and piles show their counts', () => {
  render(
    <>
      <CardStack count={12} />
      <Pile kind="draw" count={0} />
      <Pile kind="discard" count={4} top="snatch" />
    </>,
  )
  expect(screen.getByRole('img', { name: '12 cards' })).toHaveTextContent('12')
  expect(screen.getByRole('img', { name: 'Draw pile, 0 cards' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Discard pile, 4 cards, Snatch on top' })).toBeVisible()
})
