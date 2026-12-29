import { CARD_DEFS, advance, newGame, viewFor } from '../game/index.js'
import type { Card, DeckList, GameState, LogEntry, PlayerView, SeatView } from '../game/index.js'
import {
  NOTHING_HELD,
  addHeld,
  dealSteps,
  flightsOf,
  heldBy,
  motionSteps,
  sameHeld,
} from './steps.ts'
import type { MotionStep } from './steps.ts'

const card = (id: string, kind: string): Card => ({ id, kind })

function seat(id: string, cardCount: number, extra: Partial<SeatView> = {}): SeatView {
  return {
    id,
    cardCount,
    out: false,
    shielded: false,
    inFront: [],
    away: false,
    skipNext: false,
    extraTurns: 0,
    noDraw: false,
    turnPlays: 1,
    ...extra,
  }
}

const START: LogEntry[] = [{ at: 1, type: 'turn', seat: 'b', drew: true }]

function view(you: string | null, hand: Card[] | null, log: LogEntry[] = START): PlayerView {
  return {
    you,
    hand,
    seats: [seat('a', hand?.length ?? 3), seat('b', 3), seat('c', 3)],
    discard: [card('d1', 'burgle')],
    drawCount: 10,
    turn: { seat: 'b', bonusPlays: 0 },
    finishOrder: [],
    phase: { kind: 'play', deadline: 0 },
    log,
    config: {
      turnMs: 1,
      windowMs: 1,
      choiceMs: 1,
      faceUpChoiceMs: 1,
      ownChoiceMs: 1,
      botDelayMs: 1,
    },
  }
}

const HAND = [card('h1', 'pickpocket'), card('h2', 'burgle')]

function after(prev: PlayerView, entries: LogEntry[], change: Partial<PlayerView> = {}) {
  return { ...prev, ...change, log: [...prev.log, ...entries] }
}

describe('dealSteps', () => {
  const four = [...HAND, card('h3', 'burn'), card('h4', 'raise-dead')]
  const opened = (you: string | null, hand: Card[] | null, starter: string): PlayerView => ({
    ...view(you, hand, [{ at: 1, type: 'turn', seat: starter, drew: true }]),
    seats: ['a', 'b', 'c'].map((id) => seat(id, id === starter ? 4 : 3)),
    discard: [],
  })
  const to = (step: MotionStep) =>
    flightsOf(step).map(({ to }) => (to.at === 'seat' ? to.seat : to.at))

  it('deals everyone round by round from whoever starts, then the starter draws', () => {
    const steps = dealSteps(opened('a', HAND.concat(four[2]), 'b'))
    expect(steps.map((step) => step.kind)).toEqual(['deal', 'move'])
    expect(to(steps[0])).toEqual(['b', 'c', 'a', 'b', 'c', 'a', 'b', 'c', 'a'])
    expect(to(steps[1])).toEqual(['b'])
    // Only your own cards have a face.
    expect(flightsOf(steps[0]).map((flight) => flight.card?.id ?? null)).toEqual([
      null,
      null,
      'h1',
      null,
      null,
      'h2',
      null,
      null,
      'h3',
    ])
  })

  it('keeps your own first draw for last', () => {
    const steps = dealSteps(opened('a', four, 'a'))
    expect(flightsOf(steps[0]).flatMap((flight) => flight.card?.id ?? [])).toEqual([
      'h1',
      'h2',
      'h3',
    ])
    expect(flightsOf(steps[1])).toMatchObject([{ toCard: 'h4' }])
  })

  it('holds every card back until it lands, on the deck too', () => {
    expect(heldBy(dealSteps(opened('a', four, 'a')), 'a')).toEqual({
      ...NOTHING_HELD,
      seats: { b: 3, c: 3 },
      hand: ['h1', 'h2', 'h3', 'h4'],
      deck: 9,
    })
  })

  it('deals nothing once someone has played, or part of the log is gone', () => {
    const game = opened(null, null, 'b')
    expect(dealSteps(game)).toHaveLength(2)
    const played: LogEntry = { at: 2, type: 'play', seat: 'b', card: card('x', 'burn') }
    expect(dealSteps({ ...game, log: [...game.log, played] })).toEqual([])
    expect(dealSteps({ ...game, logStart: 20 })).toEqual([])
    expect(dealSteps({ ...game, log: [] })).toEqual([])
  })
})

describe('motionSteps', () => {
  it('draws your card face up into its place in your hand, and a back to anyone else', () => {
    const prev = view('a', HAND)
    const drawn = card('h3', 'raise-dead')
    const yours = after(prev, [{ at: 2, type: 'turn', seat: 'a', drew: true }], {
      hand: [...HAND, drawn],
    })
    expect(motionSteps(prev, yours)).toEqual([
      {
        kind: 'move',
        flights: [
          {
            from: { at: 'deck' },
            to: { at: 'seat', seat: 'a' },
            card: drawn,
            turn: true,
            toCard: 'h3',
          },
        ],
      },
    ])
    const theirs = after(prev, [{ at: 2, type: 'turn', seat: 'c', drew: true }])
    expect(motionSteps(prev, theirs)).toEqual([
      {
        kind: 'move',
        flights: [{ from: { at: 'deck' }, to: { at: 'seat', seat: 'c' }, card: null }],
      },
    ])
  })

  it('plays a card from your hand, or turns another player’s face up, then lands it', () => {
    const prev = view('a', HAND)
    const mine = after(prev, [{ at: 2, type: 'play', seat: 'a', card: HAND[1], target: 'b' }], {
      hand: [HAND[0]],
    })
    expect(motionSteps(prev, mine)).toEqual([
      {
        kind: 'play',
        flight: {
          from: { at: 'seat', seat: 'a' },
          to: { at: 'discard' },
          card: HAND[1],
          fromCard: 'h2',
        },
      },
    ])
    const played = card('x1', 'city-tax')
    const theirs = after(prev, [{ at: 2, type: 'play', seat: 'c', card: played }])
    expect(motionSteps(prev, theirs)).toEqual([
      {
        kind: 'play',
        flight: {
          from: { at: 'seat', seat: 'c' },
          to: { at: 'discard' },
          card: played,
          turn: true,
        },
      },
    ])
  })

  it('lands a Giant Shield in front of its player, and takes it to the pile when it drops', () => {
    const prev = view('a', HAND)
    const shield = card('s1', 'giant-shield')
    const seats = [seat('a', 2), seat('b', 3), seat('c', 2, { shielded: true, inFront: [shield] })]
    const laid = after(prev, [{ at: 2, type: 'play', seat: 'c', card: shield }], { seats })
    expect(motionSteps(prev, laid)).toEqual([
      {
        kind: 'play',
        flight: {
          from: { at: 'seat', seat: 'c' },
          to: { at: 'front', seat: 'c' },
          card: shield,
          turn: true,
        },
      },
      { kind: 'field', seats: ['c'] },
    ])
    const dropped = after(laid, [{ at: 3, type: 'turn', seat: 'c', drew: true }], {
      seats: [seat('a', 2), seat('b', 3), seat('c', 3)],
      discard: [shield, ...laid.discard],
    })
    expect(motionSteps(laid, dropped)).toEqual([
      {
        kind: 'move',
        flights: [{ from: { at: 'front', seat: 'c' }, to: { at: 'discard' }, card: shield }],
      },
      {
        kind: 'move',
        flights: [{ from: { at: 'deck' }, to: { at: 'seat', seat: 'c' }, card: null }],
      },
    ])
  })

  it('puts a force field over a player only once their Giant Shield goes up', () => {
    const shield = card('s1', 'giant-shield')
    const prev = view('a', HAND)
    const waiting = after(prev, [{ at: 2, type: 'play', seat: 'c', card: shield }], {
      seats: [seat('a', 2), seat('b', 3), seat('c', 2)],
      discard: [shield, ...prev.discard],
    })
    expect(motionSteps(prev, waiting).map((step) => step.kind)).toEqual(['play'])

    const up = after(waiting, [{ at: 3, type: 'turn', seat: 'a', drew: false }], {
      seats: [seat('a', 2), seat('b', 3), seat('c', 2, { shielded: true, inFront: [shield] })],
      discard: prev.discard,
    })
    expect(motionSteps(waiting, up)).toEqual([
      {
        kind: 'move',
        flights: [{ from: { at: 'discard' }, to: { at: 'front', seat: 'c' }, card: shield }],
      },
      { kind: 'field', seats: ['c'] },
    ])

    const stopped = after(waiting, [
      { at: 3, type: 'alibi', seat: 'b', card: card('d1', 'decoy-trap') },
      { at: 4, type: 'cancelled', seat: 'c', card: shield },
    ])
    expect(motionSteps(waiting, stopped).map((step) => step.kind)).toEqual(['play'])
  })

  it('shows stolen cards only to whoever took them', () => {
    const stolen = [card('t1', 'burn'), card('t2', 'scavenge')]
    const entry: LogEntry = { at: 2, type: 'took', seat: 'a', from: 'b', count: 2, cards: stolen }
    const taker = view('a', HAND)
    const took = motionSteps(taker, after(taker, [entry], { hand: [...HAND, ...stolen] }))
    expect(flightsOf(took[0]).map((f) => f.card)).toEqual(stolen)
    expect(flightsOf(took[0]).every((f) => f.turn && f.to.at === 'seat')).toBe(true)

    // The views of others carry no cards on the entry, as view.ts sends it.
    const { cards: _hidden, ...open } = entry
    for (const viewer of ['b', 'c', null]) {
      const prev = view(viewer, viewer === null ? null : HAND)
      const steps = motionSteps(prev, after(prev, [open]))
      expect(flightsOf(steps[0])).toHaveLength(2)
      expect(flightsOf(steps[0]).every((f) => f.card === null && !f.turn)).toBe(true)
    }
  })

  it('shows a card taken from you to you alone, lifting it from its place in your hand', () => {
    const prev = view('a', HAND)
    const next = after(prev, [{ at: 2, type: 'took', seat: 'c', from: 'a', count: 1 }], {
      hand: [HAND[0]],
    })
    expect(flightsOf(motionSteps(prev, next)[0])).toEqual([
      {
        from: { at: 'seat', seat: 'a' },
        to: { at: 'seat', seat: 'c' },
        card: HAND[1],
        fromCard: 'h2',
        lost: true,
      },
    ])
    for (const viewer of ['c', 'b', null]) {
      const other = view(viewer, viewer === null ? null : [card('o1', 'burn')])
      const seen = after(other, [{ at: 2, type: 'took', seat: 'c', from: 'a', count: 1 }])
      expect(flightsOf(motionSteps(other, seen)[0])).toEqual([
        { from: { at: 'seat', seat: 'a' }, to: { at: 'seat', seat: 'c' }, card: null },
      ])
    }
  })

  it('knows a card taken from you though its taker has played it on in the same view', () => {
    const prev = view('a', HAND)
    const next = after(
      prev,
      [
        { at: 2, type: 'took', seat: 'c', from: 'a', count: 1 },
        { at: 3, type: 'play', seat: 'c', card: HAND[0] },
        { at: 4, type: 'took', seat: 'b', from: 'a', count: 1 },
      ],
      { hand: [], discard: [HAND[0]] },
    )
    const lost = motionSteps(prev, next)
      .flatMap(flightsOf)
      .filter((f) => f.lost)
    expect(lost.map((f) => [f.card!.id, f.to])).toEqual([
      ['h1', { at: 'seat', seat: 'c' }],
      ['h2', { at: 'seat', seat: 'b' }],
    ])
  })

  it('runs Corpse Explosion one round at a time: a banner, then the round’s cards with bursts', () => {
    const prev = view(null, null)
    const boom = card('x9', 'corpse-explosion')
    const lost = [card('l1', 'burn'), card('l2', 'pickpocket'), card('l3', 'purify')]
    const next = after(prev, [
      { at: 2, type: 'play', seat: 'a', card: boom },
      { at: 3, type: 'explosion', seat: 'a', card: boom, round: 1 },
      { at: 4, type: 'burned', seat: 'b', cards: [lost[0]] },
      { at: 4, type: 'burned', seat: 'c', cards: [lost[1]] },
      { at: 5, type: 'explosion', seat: 'a', card: boom, round: 2 },
      { at: 6, type: 'burned', seat: 'b', cards: [lost[2]] },
    ])
    const steps = motionSteps(prev, next)
    expect(steps.map((s) => s.kind)).toEqual(['play', 'banner', 'move', 'banner', 'move'])
    expect(steps[1]).toEqual({ kind: 'banner', text: 'Explosion 1' })
    expect(steps[2]).toMatchObject({ bursts: ['b', 'c'] })
    expect(flightsOf(steps[2]).map((f) => [f.from, f.card, f.turn])).toEqual([
      [{ at: 'seat', seat: 'b' }, lost[0], true],
      [{ at: 'seat', seat: 'c' }, lost[1], true],
    ])
    expect(steps[3]).toEqual({ kind: 'banner', text: 'Explosion 2' })
    expect(steps[4]).toMatchObject({ bursts: ['b'] })
  })

  it('bursts on a round whose explosion came in the view before', () => {
    const boom = card('x9', 'corpse-explosion')
    const prev = view(null, null, [
      ...START,
      { at: 3, type: 'explosion', seat: 'a', card: boom, round: 1 },
    ])
    const next = after(prev, [{ at: 4, type: 'burned', seat: 'b', cards: [card('l1', 'burn')] }])
    expect(motionSteps(prev, next)).toEqual([
      expect.objectContaining({ kind: 'move', bursts: ['b'] }),
    ])
  })

  it('has nothing to show for an unchanged log, a new game or another viewer', () => {
    const prev = view('a', HAND)
    expect(motionSteps(prev, { ...prev })).toEqual([])
    const fresh = view('a', HAND, [{ at: 50, type: 'turn', seat: 'a', drew: true }])
    expect(motionSteps(prev, fresh)).toEqual([])
    expect(motionSteps(prev, view('b', HAND, [...START, ...fresh.log]))).toEqual([])
  })

  it('holds back what is still flying: seat fans, your hand and the discard pile', () => {
    const steps: MotionStep[] = [
      {
        kind: 'move',
        flights: [{ from: { at: 'deck' }, to: { at: 'seat', seat: 'c' }, card: null }],
      },
      {
        kind: 'move',
        flights: [
          {
            from: { at: 'seat', seat: 'c' },
            to: { at: 'seat', seat: 'a' },
            card: HAND[0],
            toCard: 'h1',
          },
          { from: { at: 'seat', seat: 'b' }, to: { at: 'discard' }, card: HAND[1] },
        ],
      },
      { kind: 'banner', text: 'Explosion 1' },
    ]
    const held = heldBy(steps, 'a')
    expect(held).toEqual({ seats: { c: 1 }, hand: ['h1'], discard: ['h2'], front: [], deck: 0 })
    // Landing takes one card back each, by id.
    const landed = steps.flatMap(flightsOf).reduce((h, f) => addHeld({ ...h }, f, 'a', -1), held)
    expect(sameHeld(landed, NOTHING_HELD)).toBe(true)
    expect(sameHeld(held, NOTHING_HELD)).toBe(false)
    expect(sameHeld({ ...NOTHING_HELD, seats: { c: 0 } }, NOTHING_HELD)).toBe(true)
  })
})

// Every card a log entry in a view names, which that view's viewer already sees.
function cardsIn(entry: LogEntry): Card[] {
  const found: Card[] = []
  if ('card' in entry) found.push(entry.card)
  if ('with' in entry && entry.with) found.push(entry.with)
  if ('cards' in entry && entry.cards) found.push(...entry.cards)
  return found
}

// Plays whole games on timeouts alone and checks, for every player and someone watching, that no
// step ever shows a card that viewer couldn't see in the views themselves.
describe('motionSteps over whole games', () => {
  const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 3]))
  const IDS = ['p0', 'p1', 'p2', 'p3']

  for (const seed of [
    [1, 2, 3, 4],
    [9, 9, 9, 9],
    [5, 1, 4, 2],
  ]) {
    it(`shows only what each viewer may see (seed ${seed.join('')})`, () => {
      let state: GameState = newGame(IDS, seed, 0, DECK)
      const kinds = new Set<string>()
      let losses = 0
      for (let i = 0; i < 400 && state.phase.kind !== 'over'; i++) {
        const next = advance(state, state.phase.deadline)
        for (const viewer of [...IDS, null]) {
          const before = viewFor(state, viewer)
          const now = viewFor(next, viewer)
          const visible = new Set(
            [
              ...(before.hand ?? []),
              ...(now.hand ?? []),
              ...now.discard,
              ...before.discard,
              ...now.seats.flatMap((s) => s.inFront),
              ...before.seats.flatMap((s) => s.inFront),
              ...now.log.flatMap(cardsIn),
            ].map((c) => c.id),
          )
          const lost: string[] = []
          for (const step of motionSteps(before, now)) {
            kinds.add(step.kind)
            for (const flight of flightsOf(step)) {
              if (flight.card) expect(visible).toContain(flight.card.id)
              // Only cards coming to the viewer's own hand, or leaving it, fly face up to a hand.
              if (flight.lost) lost.push(flight.card!.id)
              else if (flight.card && flight.to.at === 'seat') expect(flight.to.seat).toBe(viewer)
            }
          }
          // What really went, from the entries only the server has whole.
          const gone = next.log
            .slice(state.log.length)
            .flatMap((e) => (e.type === 'took' && e.from === viewer ? (e.cards ?? []) : []))
            .filter((c) => !now.hand?.some((held) => held.id === c.id))
          expect(lost.sort()).toEqual(gone.map((c) => c.id).sort())
          losses += lost.length
        }
        state = next
      }
      expect(kinds).toContain('play')
      expect(kinds).toContain('move')
      expect(losses).toBeGreaterThan(0)
    })
  }
})
