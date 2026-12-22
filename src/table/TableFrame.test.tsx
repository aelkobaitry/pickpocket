import { render, screen, within } from '@testing-library/react'
import { CardStack } from './CardStack'
import { Pile } from './Pile'
import { Seat } from './Seat'
import { TableFrame } from './TableFrame'
import { effectName } from './cardLook'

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

test('two players: the one opponent sits across the piles', () => {
  const { container } = renderTable(1)
  expect(namesIn(container, '.seats-left')).toEqual([])
  expect(namesIn(container, '.seats-top')).toEqual(['Seat 0'])
  expect(namesIn(container, '.seats-right')).toEqual([])
})

test('three players: one opponent on each side of the piles, none across', () => {
  const { container } = renderTable(2)
  expect(namesIn(container, '.seats-left')).toEqual(['Seat 0'])
  expect(namesIn(container, '.seats-top')).toEqual([])
  expect(namesIn(container, '.seats-right')).toEqual(['Seat 1'])
})

test('six players: two on each side and one across', () => {
  const { container } = renderTable(5)
  expect(namesIn(container, '.seats-left')).toEqual(['Seat 1', 'Seat 0'])
  expect(namesIn(container, '.seats-top')).toEqual(['Seat 2'])
  expect(namesIn(container, '.seats-right')).toEqual(['Seat 3', 'Seat 4'])
})

test('spacers set each seat near its spot on the circle', () => {
  const { container } = renderTable(2)
  const grows = (selector: string) =>
    [...container.querySelectorAll<HTMLElement>(`${selector} .seat-gap`)].map((gap) =>
      Number(gap.style.flexGrow),
    )
  expect(grows('.seats-left')).toEqual([0.25, 0.75])
  expect(grows('.seats-right')).toEqual([0.25, 0.75])
  expect(container.querySelectorAll('.seats-top > *')).toHaveLength(0)
})

test('past six players only the first five opponents get seats', () => {
  const { container } = renderTable(7)
  expect(namesIn(container, '.seats-left')).toEqual(['Seat 1', 'Seat 0'])
  expect(namesIn(container, '.seats-top')).toEqual(['Seat 2'])
  expect(namesIn(container, '.seats-right')).toEqual(['Seat 3', 'Seat 4'])
  expect(screen.getByText('piles')).toBeInTheDocument()
  expect(screen.getByText('hand')).toBeInTheDocument()
})

test('the seat groups run left, top, right, so one row can line them up clockwise', () => {
  const { container } = renderTable(5)
  const ring = container.querySelector('.seats-ring')!
  expect([...ring.children].map((group) => group.className)).toEqual([
    'seats seats-left',
    'seats seats-top',
    'seats seats-right',
  ])
})

test('a seat names the player, their card count and their state', () => {
  render(<Seat name="Fox" count={1} turn away />)
  expect(screen.getByRole('group')).toHaveAccessibleName('Fox, 1 card, Their turn, Away')
})

test('a shielded seat shows a gold badge in place of the shield in its line of marks', () => {
  const { container } = render(<Seat name="Fox" count={3} shielded skipNext />)
  expect(screen.getByRole('group')).toHaveAccessibleName(
    `Fox, 3 cards, ${effectName('shield')}, Skips turn`,
  )
  expect(container.querySelector('.shield-badge')).toHaveTextContent('Shielded')
  expect(container.querySelector('.seat-tags')).toHaveTextContent(/^Skips turn$/)
})

test('a seat with no marks shows no line for them', () => {
  const { container } = render(<Seat name="Fox" count={3} />)
  expect(container.querySelector('.seat-marks')).toBeNull()
  expect(container.querySelector('.turn-coin')).not.toHaveAttribute('data-on')
})

test('another player’s hand shows one back per card and the count', () => {
  const { container } = render(<Seat name="Fox" count={12} />)
  expect(screen.getByRole('img', { name: '12 cards' })).toHaveTextContent('12')
  expect(container.querySelectorAll('.fan-cards > .card-back')).toHaveLength(12)
})

test('an empty hand shows an empty spot', () => {
  const { container } = render(<Seat name="Fox" count={0} />)
  expect(screen.getByRole('img', { name: '0 cards' })).toHaveTextContent('0')
  expect(container.querySelectorAll('.fan-cards > .card-back')).toHaveLength(0)
  expect(container.querySelectorAll('.fan-cards > .card-empty')).toHaveLength(1)
})

test('stacks and piles show their counts', () => {
  render(
    <>
      <CardStack count={12} />
      <Pile kind="draw" count={0} />
      <Pile kind="discard" count={4} top={{ kind: 'burgle' }} />
    </>,
  )
  expect(screen.getByRole('img', { name: '12 cards' })).toHaveTextContent('12')
  expect(screen.getByRole('img', { name: 'Draw pile, 0 cards' })).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Discard pile, 4 cards, Burgle on top' })).toBeVisible()
})
