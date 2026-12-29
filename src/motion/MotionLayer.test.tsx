import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useRef } from 'react'
import type { LogEntry, PlayerView } from '../game/index.js'
import { MotionLayer } from './MotionLayer'
import { NOTHING_HELD } from './steps'
import {
  BANNER_LEAD_MS,
  BURST_MS,
  FIELD_MS,
  LIFT_MS,
  LOST_MORE_MS,
  LOST_SHOW_MS,
  MOVE_MS,
  STEP_GAP_MS,
} from './tokens'
import { Table } from '../table/Table'
import { seatingFor } from '../table/seating'
import { fakeGame } from '../test/fakeRoom'

const IDS = ['a', 'b', 'c']
const NAMES = { a: 'Fox', b: 'Owl', c: 'Cat' }

// jsdom has no layout or Web Animations: every box gets a size, and each animation waits to be
// told to finish.
let finishing: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers()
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
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (Element.prototype as { animate?: unknown }).animate
})

async function landAll() {
  await act(async () => {
    for (let round = 0; round < 6; round++) {
      finishing.splice(0).forEach((done) => done())
      await vi.advanceTimersByTimeAsync(200)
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
  const face = layer.querySelector('.motion-face')!
  expect(face).toHaveAttribute('data-kind', 'raise-dead')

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

// A draw by Owl, in flight until landAll.
async function owlDrawing(you: string | null = 'c') {
  const before = fakeGame(IDS, you, { log: [{ at: 1, type: 'turn', seat: 'a', drew: true }] })
  const view = render(table(before))
  const after = later(before, [{ at: 0, type: 'turn', seat: 'b', drew: true }], {
    seats: before.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 8 } : s)),
    turn: { seat: 'b', bonusPlays: 0 },
  })
  view.rerender(table(after))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(1)
  expect(fan('Owl')).toHaveTextContent('7')
  return { ...view, after }
}

function hidden(value: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => value })
}

test('unmounting mid-flight cancels the cards and releases every hold, with no errors', async () => {
  const errors = vi.spyOn(console, 'error')
  const onHeld = vi.fn()
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: true }] })
  function Harness({ game, layer }: { game: PlayerView; layer: boolean }) {
    const scope = useRef<HTMLDivElement>(null)
    return (
      <div ref={scope}>
        {table(game)}
        {layer && <MotionLayer game={game} scope={scope} onHeld={onHeld} />}
      </div>
    )
  }
  const { rerender, unmount } = render(<Harness game={before} layer />)
  const after = later(before, [{ at: 0, type: 'turn', seat: 'b', drew: true }], {
    seats: before.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 8 } : s)),
  })
  rerender(<Harness game={after} layer />)
  await act(async () => {})
  expect(onHeld).toHaveBeenLastCalledWith(expect.objectContaining({ seats: { b: 1 } }))
  rerender(<Harness game={after} layer={false} />)
  expect(onHeld).toHaveBeenLastCalledWith(NOTHING_HELD)
  unmount()
  await landAll()
  expect(errors).not.toHaveBeenCalled()
})

test('a new game or another seat mid-flight drops what was flying and shows the truth', async () => {
  const { rerender } = await owlDrawing()
  const fresh = fakeGame(IDS, 'c', {
    seats: fakeGame(IDS, 'c').seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 9 } : s)),
    log: [{ at: 50, type: 'turn', seat: 'a', drew: true }],
  })
  rerender(table(fresh))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
  expect(fan('Owl')).toHaveTextContent('9')

  const drawing = later(fresh, [{ at: 0, type: 'turn', seat: 'b', drew: true }], {
    seats: fresh.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 10 } : s)),
  })
  rerender(table(drawing))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(1)
  expect(fan('Owl')).toHaveTextContent('9')
  rerender(table({ ...drawing, you: 'a', hand: fakeGame(IDS, 'a').hand }))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
  expect(fan('Owl')).toHaveTextContent('10')
})

test('a view that comes while the tab is hidden replays nothing and holds nothing back', async () => {
  try {
    const { rerender, after } = await owlDrawing()
    hidden(true)
    const next = later(after, [{ at: 0, type: 'turn', seat: 'c', drew: true }], {
      seats: after.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 9 } : s)),
    })
    rerender(table(next))
    await act(async () => {})
    expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
    expect(fan('Owl')).toHaveTextContent('9')
    expect(document.querySelectorAll('.card-arriving')).toHaveLength(0)
  } finally {
    hidden(false)
  }
})

test('a step that breaks shows the truth at once, and the next one still plays', async () => {
  const animate = Element.prototype.animate
  Element.prototype.animate = vi.fn(() => {
    throw new Error('no animations here')
  })
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: true }] })
  const { rerender } = render(table(before))
  const after = later(before, [{ at: 0, type: 'turn', seat: 'b', drew: true }], {
    seats: before.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 8 } : s)),
  })
  rerender(table(after))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
  expect(fan('Owl')).toHaveTextContent('8')

  Element.prototype.animate = animate
  const next = later(after, [{ at: 0, type: 'turn', seat: 'c', drew: true }], {
    seats: after.seats.map((s) => (s.id === 'c' ? { ...s, cardCount: 8 } : s)),
    hand: [...after.hand!, { id: 'new', kind: 'burn' }],
  })
  rerender(table(next))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(1)
  await landAll()
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
})

test('a Giant Shield rises from the pile to in front of its player, shown there once it lands', async () => {
  const shield = { id: 's1', kind: 'giant-shield' }
  const before = fakeGame(IDS, 'c', {
    discard: [shield, { id: 'old', kind: 'burgle' }],
    log: [{ at: 1, type: 'play', seat: 'b', card: shield }],
  })
  const { rerender } = render(table(before))
  rerender(
    table({
      ...before,
      discard: before.discard.slice(1),
      seats: before.seats.map((s) =>
        s.id === 'b' ? { ...s, shielded: true, inFront: [shield] } : s,
      ),
    }),
  )
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(1)
  const front = () => document.querySelector('.seat[data-seat-id="b"] .seat-front-card')!
  expect(front()).toHaveClass('card-arriving')
  await landAll()
  expect(front()).not.toHaveClass('card-arriving')
})

// The Giant Shield a player put on the pile goes up over them.
function shieldUp(seat: string) {
  const shield = { id: 's1', kind: 'giant-shield' }
  const before = fakeGame(IDS, 'c', {
    discard: [shield],
    log: [{ at: 1, type: 'play', seat, card: shield }],
  })
  const { rerender } = render(table(before))
  rerender(
    table({
      ...before,
      discard: [],
      seats: before.seats.map((s) =>
        s.id === seat ? { ...s, shielded: true, inFront: [shield] } : s,
      ),
    }),
  )
}

test.each([
  ['another player', 'b'],
  ['you', 'c'],
])('a force field shows over %s once their shield lands, then goes', async (_who, seat) => {
  shieldUp(seat)
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(1)
  expect(document.querySelector('.motion-field')).toBeNull()

  await act(async () => {
    finishing.splice(0).forEach((done) => done())
    await vi.advanceTimersByTimeAsync(STEP_GAP_MS)
  })
  const fields = document.querySelectorAll('.motion-layer .motion-field')
  expect([...fields].map((field) => field.getAttribute('data-field-seat'))).toEqual([seat])

  await act(async () => {
    await vi.advanceTimersByTimeAsync(FIELD_MS)
  })
  expect(document.querySelector('.motion-field')).toBeNull()
})

test('hiding the tab takes a force field down', async () => {
  shieldUp('b')
  await landAll()
  expect(document.querySelectorAll('.motion-field')).toHaveLength(1)
  try {
    hidden(true)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(document.querySelector('.motion-field')).toBeNull()
  } finally {
    hidden(false)
  }
})

test('with reduced motion the force field shows though the shield does not fly', async () => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  )
  shieldUp('b')
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
  expect(document.querySelectorAll('.motion-field')).toHaveLength(1)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(FIELD_MS)
  })
  expect(document.querySelector('.motion-field')).toBeNull()
})

test('an explosion burst plays out after the burned cards land', async () => {
  const boom = { id: 'x', kind: 'corpse-explosion' }
  const lost = { id: 'l1', kind: 'burgle' }
  const before = fakeGame(IDS, null, { log: [{ at: 1, type: 'play', seat: 'a', card: boom }] })
  const { rerender } = render(table(before))
  rerender(
    table(
      later(
        before,
        [
          { at: 0, type: 'explosion', seat: 'a', card: boom, round: 1 },
          { at: 0, type: 'burned', seat: 'b', cards: [lost] },
        ],
        {
          discard: [lost],
          seats: before.seats.map((s) => (s.id === 'b' ? { ...s, cardCount: 6 } : s)),
        },
      ),
    ),
  )
  await act(async () => {
    await vi.advanceTimersByTimeAsync(BANNER_LEAD_MS + 200)
  })
  expect(document.querySelectorAll('.motion-card')).toHaveLength(1)
  expect(document.querySelector('.motion-burst')).not.toBeNull()
  await act(async () => {
    finishing.splice(0).forEach((done) => done())
    await vi.advanceTimersByTimeAsync(50)
  })
  // The card has landed, but the burst is still fading.
  expect(document.querySelector('.motion-burst')).not.toBeNull()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(BURST_MS)
  })
  expect(document.querySelector('.motion-burst')).toBeNull()
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
})

// Fox takes two of your cards.
function robbed(then: LogEntry[] = []) {
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: false }] })
  const lost = before.hand!.slice(0, 2)
  const { rerender } = render(table(before))
  const game = later(before, [{ at: 0, type: 'took', seat: 'a', from: 'c', count: 2 }, ...then], {
    hand: before.hand!.slice(2),
    seats: before.seats.map((s) => ({
      ...s,
      cardCount: s.cardCount + (s.id === 'a' ? 2 : s.id === 'c' ? -2 : 0),
    })),
  })
  rerender(table(game))
  return { lost, game, rerender }
}

const timings = () =>
  vi
    .mocked(Element.prototype.animate)
    .mock.calls.map(([, timing]) => timing as { duration: number })

test('cards taken from you show their faces long enough to read, then leave face down', async () => {
  const { lost } = robbed()
  await act(async () => {})
  const cards = [...document.querySelectorAll('.motion-card')]
  expect(cards.map((el) => el.querySelector('.motion-face')?.getAttribute('data-kind'))).toEqual(
    lost.map((card) => card.kind),
  )
  expect(cards.every((el) => el.querySelector('.motion-back'))).toBe(true)

  const total = LIFT_MS + LOST_SHOW_MS + LOST_MORE_MS + MOVE_MS
  for (const { duration } of timings()) expect(duration).toBe(total)
  // The face shows from the start until the card is on its way, and the back only after.
  const calls = vi.mocked(Element.prototype.animate).mock
  const of = (part: string) => {
    const i = calls.contexts.findIndex((el) => (el as Element).classList.contains(part))
    return (calls.calls[i][0] as Keyframe[]).map(({ offset, opacity }) => [offset, opacity])
  }
  const turn = of('motion-face')[1][0] as number
  expect(turn * total).toBeGreaterThan(total - MOVE_MS)
  expect(of('motion-face')).toEqual([
    [0, 1],
    [turn, 1],
    [turn, 0],
    [1, 0],
  ])
  expect(of('motion-back')[0]).toEqual([0, 0])

  await landAll()
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
  expect(fan('Fox')).toHaveTextContent('10')
})

test('cards taken from you keep their time when more moves wait behind them', async () => {
  robbed(['b', 'a', 'b', 'a'].map((seat) => ({ at: 0, type: 'turn', seat, drew: true })))
  await act(async () => {})
  const first = timings()[0]
  expect(first.duration).toBe(LIFT_MS + LOST_SHOW_MS + LOST_MORE_MS + MOVE_MS)
})

test('cards taken from you leave at once when a question comes up, and never stop over one', async () => {
  const animations: { currentTime: number }[] = []
  Element.prototype.animate = vi.fn(() => {
    const animation = { currentTime: 700, finished: new Promise(() => {}), cancel: vi.fn() }
    animations.push(animation)
    return animation as unknown as Animation
  })
  const { rerender, game } = robbed()
  await act(async () => {})
  expect(animations.every(({ currentTime }) => currentTime === 700)).toBe(true)
  const seating = seatingFor(game, { names: NAMES })
  rerender(<Table game={game} seating={seating} ready={[game.hand![0].id]} />)
  const leaves = LIFT_MS + LOST_SHOW_MS + LOST_MORE_MS
  expect(animations.every(({ currentTime }) => currentTime === leaves)).toBe(true)
})

test('a card taken while you are asked something slides straight to its taker', async () => {
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: false }] })
  const ask = (game: PlayerView) => (
    <Table game={game} seating={seatingFor(game, { names: NAMES })} ready={[game.hand![0].id]} />
  )
  const { rerender } = render(ask(before))
  const took: LogEntry = { at: 0, type: 'took', seat: 'a', from: 'c', count: 1 }
  rerender(ask(later(before, [took], { hand: before.hand!.slice(0, -1) })))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-lost .motion-face')).toHaveLength(1)
  for (const { duration } of timings()) expect(duration).toBe(MOVE_MS)
})

test('with reduced motion cards taken from you fade in and out without moving', async () => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList,
  )
  robbed()
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card .motion-face')).toHaveLength(2)
  expect(document.querySelector('.motion-back')).toBeNull()
  for (const [frames] of vi.mocked(Element.prototype.animate).mock.calls) {
    expect(new Set((frames as Keyframe[]).map((frame) => frame.transform)).size).toBe(1)
    expect((frames as Keyframe[]).map((frame) => frame.opacity)).toEqual([0, 1, 1, 0])
  }
  await landAll()
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
})

// Strict mode, which development and nothing else runs in, mounts everything twice.
test.each([false, true])(
  'a game that opens deals its first cards out of the deck, and only then shows them (strict: %s)',
  async (reactStrictMode) => {
    const log: LogEntry[] = [{ at: 1, type: 'turn', seat: 'a', drew: true }]
    const game = fakeGame(IDS, 'c', { log, discard: [], drawCount: 20 })
    const deck = () => document.querySelector('[data-pile="draw"] .stack-count')!
    render(<Table game={game} seating={seatingFor(game, { names: NAMES })} opening />, {
      reactStrictMode,
    })
    await act(async () => {})
    expect(document.querySelectorAll('.motion-card')).toHaveLength(21)
    expect(fan('Owl')).toHaveTextContent('0')
    expect(deck()).toHaveTextContent('41')
    expect(document.querySelectorAll('.hand > .card-arriving')).toHaveLength(7)
    // The words for a screen reader have the truth from the start.
    expect(screen.getByRole('img', { name: 'Draw pile, 20 cards' })).toBeInTheDocument()

    // The hands, then Fox's own draw.
    await landAll()
    await landAll()
    expect(fan('Owl')).toHaveTextContent('7')
    expect(fan('Fox')).toHaveTextContent('8')
    expect(deck()).toHaveTextContent('20')
    expect(document.querySelectorAll('.motion-card, .card-arriving')).toHaveLength(0)
  },
)

test('a page opened during a game deals nothing', async () => {
  const log: LogEntry[] = [{ at: 1, type: 'turn', seat: 'a', drew: true }]
  render(table(fakeGame(IDS, 'c', { log })))
  await act(async () => {})
  expect(document.querySelectorAll('.motion-card')).toHaveLength(0)
})

describe('the end of a game', () => {
  const log: LogEntry[] = [{ at: 1, type: 'turn', seat: 'a', drew: true }]
  const burn = { id: 'last', kind: 'burn' }
  const status = (moving: boolean) => (moving ? 'landing' : 'result')
  const show = (game: PlayerView) => (
    <Table game={game} seating={seatingFor(game, { names: NAMES })} status={status} />
  )
  const before = fakeGame(IDS, 'c', { log })
  const won = (winners: string[]) =>
    later(before, [{ at: 0, type: 'burned', seat: 'b', cards: [burn] }], {
      discard: [burn],
      phase: { kind: 'over', winners, tie: winners.length > 1 },
    })
  const coins = () => document.querySelectorAll('.win-coin').length
  const gold = () => document.querySelector('.win-aura')!.hasAttribute('data-on')

  test('the result waits for the last card to land, then coins burst from the winner', async () => {
    const { rerender } = render(show(before))
    rerender(show(won(['c'])))
    await act(async () => {})
    expect(screen.getByText('landing')).toBeInTheDocument()
    expect(coins()).toBe(0)
    expect(gold()).toBe(false)

    await act(async () => {
      finishing.splice(0).forEach((done) => done())
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByText('result')).toBeInTheDocument()
    expect(coins()).toBe(18)
    expect(gold()).toBe(true)
    expect(document.querySelector('.win-coins')).toHaveAttribute('inert')

    // They go once they have fallen; the gold stays.
    await landAll()
    expect(coins()).toBe(0)
    expect(gold()).toBe(true)
  })

  test.each([
    ['cards land', won(['c'])],
    ['nothing moves', { ...won(['c']), log }],
  ])('the result comes up once, when %s', async (_, end) => {
    const mounts = vi.fn()
    function Result() {
      useEffect(mounts, [])
      return <p>the result</p>
    }
    const show = (game: PlayerView) => (
      <Table
        game={game}
        seating={seatingFor(game, { names: NAMES })}
        status={(moving) => !moving && game.phase.kind === 'over' && <Result />}
      />
    )
    const { rerender } = render(show(before))
    rerender(show(end))
    await act(async () => {})
    await landAll()
    expect(screen.getByText('the result')).toBeInTheDocument()
    expect(mounts).toHaveBeenCalledOnce()
  })

  test('players who tie each get some, and only their seats turn gold', async () => {
    const { rerender } = render(show(before))
    rerender(show({ ...won(['a', 'b']), log }))
    await act(async () => {})
    expect(coins()).toBe(20)
    expect(gold()).toBe(false)
    const seats = [...document.querySelectorAll('.seat[data-won]')]
    expect(seats.map((seat) => seat.getAttribute('data-seat-id')).sort()).toEqual(['a', 'b'])
  })

  test('a page opened on a finished game shows the result with no burst', async () => {
    render(show(won(['c'])))
    await act(async () => {})
    expect(screen.getByText('result')).toBeInTheDocument()
    expect(gold()).toBe(true)
    expect(coins()).toBe(0)
  })
})

test.each([
  ['raise-dead', 1],
  ['burgle', 0],
])('only a legendary card gleams in the middle (%s)', async (kind, gleams) => {
  const played = { id: 'p', kind }
  const before = fakeGame(IDS, 'c', { log: [{ at: 1, type: 'turn', seat: 'a', drew: true }] })
  const { rerender } = render(table(before))
  rerender(
    table(later(before, [{ at: 0, type: 'play', seat: 'a', card: played }], { discard: [played] })),
  )
  await act(async () => {})
  expect(document.querySelectorAll('.motion-face')).toHaveLength(1)
  expect(document.querySelectorAll('.motion-halo, .motion-gleam')).toHaveLength(gleams * 2)
})
