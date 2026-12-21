import { act, fireEvent, render, screen } from '@testing-library/react'
import type { LogEntry, PlayerView } from '../game/index.js'
import { Table } from '../table/Table'
import { seatingFor } from '../table/seating'
import { fakeGame } from '../test/fakeRoom'

const IDS = ['a', 'b', 'c']
const NAMES = { a: 'Fox', b: 'Owl', c: 'Cat' }

// jsdom has no layout or Web Animations: every box gets a size, and each animation waits to be
// told to finish.
let finishing: (() => void)[] = []
beforeEach(() => {
  finishing = []
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 20, y: 30, width: 40, height: 56 }),
  )
  Element.prototype.animate = vi.fn(() => {
    let done = () => {}
    const finished = new Promise<void>((resolve) => (done = resolve))
    finishing.push(done)
    return { finished, cancel: vi.fn() } as unknown as Animation
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  delete (Element.prototype as { animate?: unknown }).animate
})

async function landAll() {
  await act(async () => {
    for (let round = 0; round < 6; round++) {
      finishing.splice(0).forEach((done) => done())
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  })
}

function later(game: PlayerView, entries: LogEntry[], change: Partial<PlayerView>): PlayerView {
  return {
    ...game,
    ...change,
    log: [...game.log, ...entries.map((e, i) => ({ ...e, at: 100 + i }))],
  }
}

function table(game: PlayerView, onPlay?: (id: string) => void) {
  return <Table game={game} seating={seatingFor(game, { names: NAMES })} onPlay={onPlay} />
}

const fan = (name: string) =>
  screen.getByRole('group', { name: new RegExp(`^${name},`) }).querySelector('.stack-count')!

test('a card drawn by another player lands on their fan before it counts there', async () => {
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: true }] })
  const { rerender } = render(table(before))
  expect(fan('Owl')).toHaveTextContent('7')

  const after = later(before, [{ at: 0, type: 'turn', seat: 'b', drew: true }], {
    seats: before.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 8 } : s)),
    drawCount: before.drawCount - 1,
    turn: { seat: 'b', bonusPlays: 0 },
  })
  rerender(table(after))
  await act(async () => {})
  // In flight: a back over the table, and Owl's fan still at 7, though their label has the truth.
  expect(document.querySelectorAll('.motion-layer .motion-card .card-back')).toHaveLength(1)
  expect(fan('Owl')).toHaveTextContent('7')
  expect(screen.getByRole('group', { name: /^Owl, 8 cards/ })).toBeInTheDocument()

  await landAll()
  expect(fan('Owl')).toHaveTextContent('8')
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
})

test('your drawn card keeps its place hidden until it lands, and the table still takes presses', async () => {
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'b', drew: true }] })
  const onPlay = vi.fn()
  const { rerender } = render(table(before, onPlay))
  const drawn = { id: 'new', kind: 'raise-dead' }
  const after = later(before, [{ at: 0, type: 'turn', seat: 'c', drew: true }], {
    hand: [...before.hand!, drawn],
    seats: before.seats.map((s) => (s.id === 'c' ? { ...s, cardCount: 8 } : s)),
    turn: { seat: 'c', bonusPlays: 0 },
  })
  rerender(table(after, onPlay))
  await act(async () => {})

  const layer = document.querySelector('.motion-layer') as HTMLElement
  expect(layer).toHaveAttribute('aria-hidden', 'true')
  expect(layer).toHaveAttribute('inert')
  expect(layer.style.pointerEvents).toBe('none')
  // The flying card turns face up on the way, so it carries both faces.
  expect(layer.querySelector('.motion-back')).not.toBeNull()
  expect(layer.querySelector('.motion-face')).toHaveAttribute('data-kind', 'raise-dead')

  const arriving = document.querySelector('[data-card-id="new"]')!
  expect(arriving).toHaveClass('card-arriving')
  // Cards in flight never take a press meant for the table.
  fireEvent.click(document.querySelector('[data-card-id="c1"]')!)
  fireEvent.click(document.querySelector('[data-card-id="c1"]')!)
  expect(onPlay).toHaveBeenCalledWith('c1')

  await landAll()
  expect(document.querySelector('[data-card-id="new"]')).not.toHaveClass('card-arriving')
})

test('a played card lands on the discard pile before it shows on top', async () => {
  const before = fakeGame(IDS, 'c', {
    discard: [{ id: 'old', kind: 'burgle' }],
    log: [{ at: 1, type: 'turn', seat: 'a', drew: true }],
  })
  const { rerender } = render(table(before))
  const played = { id: 'p1', kind: 'city-tax' }
  const after = later(before, [{ at: 0, type: 'play', seat: 'a', card: played }], {
    discard: [played, ...before.discard],
    seats: before.seats.map((s) => (s.id === 'a' ? { ...s, cardCount: 7 } : s)),
  })
  rerender(table(after))
  await act(async () => {})
  expect(screen.getByRole('button', { name: /^Discard pile, 1 card, Burgle on top/ })).toBeVisible()
  await landAll()
  expect(
    screen.getByRole('button', { name: /^Discard pile, 2 cards, City Tax on top/ }),
  ).toBeVisible()
})

test('a Corpse Explosion round shows its banner', async () => {
  const boom = { id: 'x', kind: 'corpse-explosion' }
  const before = fakeGame(IDS, null, { log: [{ at: 1, type: 'play', seat: 'a', card: boom }] })
  const { rerender } = render(table(before))
  rerender(
    table(later(before, [{ at: 0, type: 'explosion', seat: 'a', card: boom, round: 2 }], {})),
  )
  await act(async () => {})
  expect(document.querySelector('.motion-banner')).toHaveTextContent('Explosion 2')
})

test('with reduced motion nothing flies: cards show in place at once', async () => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: true }] })
  const { rerender } = render(table(before))
  const after = later(before, [{ at: 0, type: 'turn', seat: 'b', drew: true }], {
    seats: before.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 8 } : s)),
  })
  rerender(table(after))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
  expect(fan('Owl')).toHaveTextContent('8')
})
