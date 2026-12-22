import { render } from '@testing-library/react'
import type { PlayerView } from '../game/index.js'
import { Table } from '../table/Table'
import { seatingFor } from '../table/seating'
import { fakeGame } from '../test/fakeRoom'
import { MOVE_MS } from './tokens'

const IDS = ['a', 'b', 'c']
const NAMES = { a: 'Fox', b: 'Owl', c: 'Cat' }

const coin = (seat: string) =>
  document.querySelector<HTMLElement>(`.turn-coin[data-coin-seat="${seat}"]`)!
const table = (game: PlayerView) => (
  <Table game={game} seating={seatingFor(game, { names: NAMES })} />
)
const turnOf = (seat: string) => fakeGame(IDS, 'a', { turn: { seat, bonusPlays: 0 } })

// jsdom has no layout: each seat's coin gets a place of its own along a line.
const X: Record<string, number> = { a: 10, b: 110, c: 210 }
let animate: ReturnType<typeof vi.fn>
let flight: { onfinish: (() => void) | null; cancel: ReturnType<typeof vi.fn> }
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const seat = this.getAttribute('data-coin-seat')
    return DOMRect.fromRect({ x: seat ? X[seat] : 0, y: 40, width: 14, height: 14 })
  })
  flight = { onfinish: null, cancel: vi.fn() }
  animate = vi.fn(() => flight)
  Element.prototype.animate = animate as unknown as Element['animate']
})
afterEach(() => {
  vi.restoreAllMocks()
  delete (Element.prototype as { animate?: unknown }).animate
})

test('one coin shows, by the name of whoever’s turn it is, yours included', () => {
  const { rerender } = render(table(turnOf('b')))
  const on = () => [...document.querySelectorAll('.turn-coin[data-on]')]
  expect(on()).toEqual([coin('b')])
  expect(coin('b')).toHaveAttribute('aria-hidden', 'true')
  // Every name keeps its room, so nothing moves as the turn passes.
  expect(document.querySelectorAll('.turn-coin')).toHaveLength(3)
  rerender(table(turnOf('a')))
  expect(on()).toEqual([coin('a')])
  expect(coin('a').closest('.your-seat')).not.toBeNull()
})

test('when the turn passes the coin slides from the last name to the next', () => {
  const { rerender } = render(table(turnOf('b')))
  expect(animate).not.toHaveBeenCalled()
  rerender(table(turnOf('c')))
  expect(animate).toHaveBeenCalledTimes(1)
  const [frames, options] = animate.mock.calls[0]
  expect(frames).toEqual([{ transform: 'translate(-100px, 0px)' }, { transform: 'none' }])
  expect(options).toMatchObject({ duration: MOVE_MS })
  const flyer = document.querySelector<HTMLElement>('.turn-coin-flyer')!
  expect(flyer.parentElement).toBe(document.body)
  expect(flyer.style.left).toBe('210px')
  expect(coin('c').style.opacity).toBe('0')

  flight.onfinish?.()
  expect(document.querySelector('.turn-coin-flyer')).toBeNull()
  expect(coin('c').style.opacity).toBe('')
})

test('a turn passing again mid-slide lands the first coin at once', () => {
  const { rerender } = render(table(turnOf('b')))
  rerender(table(turnOf('c')))
  rerender(table(turnOf('a')))
  expect(flight.cancel).toHaveBeenCalled()
  expect(document.querySelectorAll('.turn-coin-flyer')).toHaveLength(1)
  expect(coin('c').style.opacity).toBe('')
  expect(coin('a').style.opacity).toBe('0')
})

test('with reduced motion the coin just moves', () => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query.includes('reduce'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )
  const { rerender } = render(table(turnOf('b')))
  rerender(table(turnOf('c')))
  expect(animate).not.toHaveBeenCalled()
  expect(coin('c')).toHaveAttribute('data-on')
})

test('no coin shows once the game is over', () => {
  render(table(fakeGame(IDS, 'a', { phase: { kind: 'over', winners: ['a'], tie: false } })))
  expect(document.querySelector('.turn-coin[data-on]')).toBeNull()
})
