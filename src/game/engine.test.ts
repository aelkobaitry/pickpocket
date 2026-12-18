import { CARD_DEFS } from './cards'
import type { Card } from './deck'
import { advance, applyAction, legalTargets, newGame } from './engine'
import type { ActionResult, GameState, PlayAction } from './types'
import { DEFAULT_GAME_CONFIG } from './types'

const T0 = 1_000_000
const SEED = [1, 2, 3, 4]
const { turnMs, botDelayMs } = DEFAULT_GAME_CONFIG

const PLAYER = CARD_DEFS.find((d) => d.targeting === 'player')!.kind
const SELF = CARD_DEFS.find((d) => d.targeting === 'self')!.kind
const CANCEL = CARD_DEFS.find((d) => d.targeting === 'card')!.kind

function ids(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `p${i}`)
}

let nextCard = 0
function cards(kind: string, n = 1): Card[] {
  return Array.from({ length: n }, () => ({ id: `t${++nextCard}`, kind }))
}

// A table with exactly these hands, seat `turn` to play, deadline T0 + turnMs.
function table(hands: Card[][], turn = 0, drawPile: Card[] = cards(SELF, 5)): GameState {
  const base = newGame(ids(hands.length), SEED, T0)
  return {
    ...base,
    seats: base.seats.map((s, i) => ({ ...s, hand: hands[i], out: hands[i].length === 0 })),
    drawPile,
    turn: { seat: turn, playsLeft: 1 },
    phase: { kind: 'play', deadline: T0 + turnMs },
    log: [],
  }
}

function play(seat: string, cardId: string, target?: string): PlayAction {
  return { type: 'play', seat, cardId, ...(target === undefined ? {} : { target }) }
}

function ok(result: ActionResult): GameState {
  if (!result.ok) throw new Error(`Expected ok, got ${result.error}`)
  return result.state
}

function errorOf(result: ActionResult): string | undefined {
  return result.ok ? undefined : result.error
}

function hand(state: GameState, seat: number): string[] {
  return state.seats[seat].hand.map((c) => c.id)
}

describe('newGame', () => {
  test('deals 7 each and the first seat has drawn its turn card', () => {
    const state = newGame(ids(4), SEED, T0)
    const first = state.turn.seat
    state.seats.forEach((s, i) => expect(s.hand).toHaveLength(i === first ? 8 : 7))
    expect(state.drawPile).toHaveLength(4 * 6 - 1)
    expect(state.discard).toEqual([])
    expect(state.turn.playsLeft).toBe(1)
    expect(state.phase).toEqual({ kind: 'play', deadline: T0 + turnMs })
    expect(state.log).toEqual([{ at: T0, type: 'turn', seat: `p${first}`, drew: true }])
  })

  test('the first seat varies across seeds', () => {
    const firsts = new Set(
      Array.from({ length: 30 }, (_, i) => newGame(ids(5), [i, 7, 7, 7], T0).turn.seat),
    )
    expect(firsts.size).toBeGreaterThan(2)
  })

  test('is repeatable from the seed', () => {
    expect(newGame(ids(6), SEED, T0)).toEqual(newGame(ids(6), SEED, T0))
  })

  test('refuses duplicate or empty seat ids and bad player counts', () => {
    expect(() => newGame(['a', 'a', 'b'], SEED, T0)).toThrow(RangeError)
    expect(() => newGame(['a', '', 'b'], SEED, T0)).toThrow(RangeError)
    expect(() => newGame(ids(2), SEED, T0)).toThrow(RangeError)
    expect(() => newGame(ids(9), SEED, T0)).toThrow(RangeError)
  })

  test('takes config overrides', () => {
    const state = newGame(ids(3), SEED, T0, { turnMs: 5_000 })
    expect(state.phase).toEqual({ kind: 'play', deadline: T0 + 5_000 })
    expect(state.config.windowMs).toBe(DEFAULT_GAME_CONFIG.windowMs)
  })
})

describe('play validation', () => {
  const [a, b, c] = [cards(PLAYER, 2), cards(SELF, 2), cards(SELF, 2)]
  const base = table([a, b, c])

  test('only the turn seat may play', () => {
    expect(errorOf(applyAction(base, play('p1', b[0].id), T0))).toBe('not-your-turn')
  })

  test('an unknown seat is refused', () => {
    expect(errorOf(applyAction(base, play('nobody', a[0].id, 'p1'), T0))).toBe('unknown-seat')
  })

  test('the card must be in the hand', () => {
    expect(errorOf(applyAction(base, play('p0', b[0].id), T0))).toBe('card-not-in-hand')
    expect(errorOf(applyAction(base, play('p0', 'nope'), T0))).toBe('card-not-in-hand')
  })

  test('nothing can be played outside the play phase', () => {
    const windowed: GameState = {
      ...base,
      phase: {
        kind: 'window',
        played: { seat: 'p0', card: a[1], target: 'p1' },
        alibis: [],
        deadline: T0 + 7_000,
      },
    }
    expect(errorOf(applyAction(windowed, play('p0', a[0].id, 'p1'), T0))).toBe('wrong-phase')
    const over: GameState = { ...base, phase: { kind: 'over', winners: ['p0'], tie: false } }
    expect(errorOf(applyAction(over, play('p0', a[0].id, 'p1'), T0))).toBe('game-over')
  })

  test('a player card needs a target while a legal one exists', () => {
    expect(errorOf(applyAction(base, play('p0', a[0].id), T0))).toBe('target-required')
  })

  test('the target must be another seat that is in and not shielded', () => {
    const state: GameState = {
      ...table([a, [], c, cards(SELF, 2)]),
      seats: table([a, [], c, cards(SELF, 2)]).seats.map((s) =>
        s.id === 'p3' ? { ...s, shielded: true } : s,
      ),
    }
    expect(legalTargets(state, 'p0')).toEqual(['p2'])
    for (const target of ['p0', 'p1', 'p3', 'nobody']) {
      expect(errorOf(applyAction(state, play('p0', a[0].id, target), T0))).toBe('illegal-target')
    }
    expect(applyAction(state, play('p0', a[0].id, 'p2'), T0).ok).toBe(true)
  })

  test('with no legal target a player card is played with none', () => {
    const state: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 'p0' ? s : { ...s, shielded: true })),
    }
    expect(legalTargets(state, 'p0')).toEqual([])
    expect(errorOf(applyAction(state, play('p0', a[0].id, 'p1'), T0))).toBe('illegal-target')
    const after = ok(applyAction(state, play('p0', a[0].id), T0))
    expect(after.log[0]).toEqual({ at: T0, type: 'play', seat: 'p0', card: a[0] })
  })

  test('self and cancel cards take no target', () => {
    const state = table([[...cards(SELF), ...cards(CANCEL)], b, c])
    const [self, cancel] = state.seats[0].hand
    expect(errorOf(applyAction(state, play('p0', self.id, 'p1'), T0))).toBe('no-target-allowed')
    expect(errorOf(applyAction(state, play('p0', cancel.id, 'p1'), T0))).toBe('no-target-allowed')
    expect(applyAction(state, play('p0', self.id), T0).ok).toBe(true)
    expect(applyAction(state, play('p0', cancel.id), T0).ok).toBe(true)
  })
})

describe('turns', () => {
  test('a played card goes to the discard pile and the next seat draws from the top', () => {
    const pile = cards(SELF, 3)
    const state = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0, pile)
    const played = state.seats[0].hand[0]
    const after = ok(applyAction(state, play('p0', played.id), T0 + 10))
    expect(after.discard).toEqual([played])
    expect(hand(after, 0)).toEqual([state.seats[0].hand[1].id])
    expect(hand(after, 1)).toEqual([...hand(state, 1), pile[0].id])
    expect(after.drawPile).toEqual(pile.slice(1))
    expect(after.turn).toEqual({ seat: 1, playsLeft: 1 })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 10 + turnMs })
    expect(after.log).toEqual([
      { at: T0 + 10, type: 'play', seat: 'p0', card: played },
      { at: T0 + 10, type: 'turn', seat: 'p1', drew: true },
    ])
  })

  test('the turn passes clockwise, wraps around and skips seats that are out', () => {
    const state = table([cards(SELF, 3), [], cards(SELF, 3), cards(SELF, 3)], 0)
    let s = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(s.turn.seat).toBe(2)
    s = ok(applyAction(s, play('p2', s.seats[2].hand[0].id), T0))
    expect(s.turn.seat).toBe(3)
    s = ok(applyAction(s, play('p3', s.seats[3].hand[0].id), T0))
    expect(s.turn.seat).toBe(0)
  })

  test('drawing stops when the pile is empty', () => {
    const state = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0, [])
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.log[1]).toEqual({ at: T0, type: 'turn', seat: 'p1', drew: false })
  })

  test('a seat with plays left plays again with a fresh deadline', () => {
    const base = table([cards(SELF, 3), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = { ...base, turn: { seat: 0, playsLeft: 2 } }
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0 + 5))
    expect(after.turn).toEqual({ seat: 0, playsLeft: 1 })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 5 + turnMs })
    expect(after.seats[0].hand).toHaveLength(2)
  })

  test('a turn start clears the shield and uses waiting extra plays', () => {
    const base = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 'p1' ? { ...s, shielded: true, extraPlays: 1 } : s)),
    }
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(after.turn).toEqual({ seat: 1, playsLeft: 2 })
    expect(after.seats[1]).toMatchObject({ shielded: false, extraPlays: 0 })
  })

  test('an away seat gets the bot delay instead of a full turn', () => {
    const base = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 'p1' ? { ...s, away: true } : s)),
    }
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + botDelayMs })
  })
})

describe('going out and winning', () => {
  test('a seat that plays its last card goes out and the turn moves on', () => {
    const state = table([cards(SELF, 1), cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(after.seats[0].out).toBe(true)
    expect(after.finishOrder).toEqual([['p0']])
    expect(after.turn.seat).toBe(1)
    expect(after.log).toContainEqual({ at: T0, type: 'out', seats: ['p0'] })
  })

  test('a seat with plays left that goes out does not play again', () => {
    const base = table([cards(SELF, 1), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = { ...base, turn: { seat: 0, playsLeft: 2 } }
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(after.turn).toEqual({ seat: 1, playsLeft: 1 })
  })

  test('the last seat still in wins', () => {
    const state = table([cards(SELF, 1), [], cards(SELF, 2)], 0)
    const after = ok(applyAction(state, play('p0', state.seats[0].hand[0].id), T0))
    expect(after.phase).toEqual({ kind: 'over', winners: ['p2'], tie: false })
    expect(after.finishOrder).toEqual([['p0']])
    expect(after.log.at(-1)).toEqual({ at: T0, type: 'over', winners: ['p2'], tie: false })
    expect(errorOf(applyAction(after, play('p2', after.seats[2].hand[0].id), T0))).toBe('game-over')
  })

  // Only card effects (T-07) can empty another seat's hand, so those empty hands are set up here.
  function withEmptyButIn(state: GameState, seat: string): GameState {
    return { ...state, seats: state.seats.map((s) => (s.id === seat ? { ...s, out: false } : s)) }
  }

  test('seats that empty together go out as one group', () => {
    const state = withEmptyButIn(
      table([cards(SELF, 1), [], cards(SELF, 2), [], cards(SELF, 2)], 0),
      'p3',
    )
    const after = ok(
      applyAction({ ...state, finishOrder: [['p1']] }, play('p0', state.seats[0].hand[0].id), T0),
    )
    expect(after.finishOrder).toEqual([['p1'], ['p0', 'p3']])
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + turnMs })
    expect(after.turn.seat).toBe(2)
  })

  test('when the last seats empty together they tie', () => {
    const state = withEmptyButIn(table([cards(SELF, 1), [], []], 0), 'p2')
    const after = ok(
      applyAction({ ...state, finishOrder: [['p1']] }, play('p0', state.seats[0].hand[0].id), T0),
    )
    expect(after.phase).toEqual({ kind: 'over', winners: ['p0', 'p2'], tie: true })
    expect(after.finishOrder).toEqual([['p1'], ['p0', 'p2']])
  })
})

describe('advance', () => {
  test('returns the same state while no deadline has passed', () => {
    const state = newGame(ids(3), SEED, T0)
    expect(advance(state, T0 + turnMs - 1)).toBe(state)
    const over: GameState = { ...state, phase: { kind: 'over', winners: ['p0'], tie: false } }
    expect(advance(over, T0 + 10 * turnMs)).toBe(over)
  })

  test('a passed play deadline plays a random card, counting on from the deadline', () => {
    const state = newGame(ids(4), SEED, T0)
    const after = advance(state, T0 + 3 * turnMs + 5)
    const autos = after.log.filter((e) => e.type === 'play')
    expect(autos).toHaveLength(3)
    expect(autos.map((e) => e.at)).toEqual([T0 + turnMs, T0 + 2 * turnMs, T0 + 3 * turnMs])
    for (const entry of autos) expect(entry).toMatchObject({ auto: true })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 4 * turnMs })
    expect(after.discard).toHaveLength(3)
  })

  test('an automatic player card picks a legal target', () => {
    const state = table([cards(PLAYER, 2), cards(SELF, 2), []], 0)
    const after = advance(state, T0 + turnMs)
    expect(after.log[0]).toMatchObject({ type: 'play', seat: 'p0', target: 'p1', auto: true })
  })

  test('a late action is judged after the deadline settles', () => {
    const state = newGame(ids(3), SEED, T0)
    const seat = state.seats[state.turn.seat]
    expect(errorOf(applyAction(state, play(seat.id, seat.hand[0].id), T0 + turnMs))).toBe(
      'not-your-turn',
    )
  })
})

function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeDeep)
    Object.freeze(value)
  }
  return value
}

function firstLegalPlay(state: GameState): PlayAction {
  const seat = state.seats[state.turn.seat]
  const card = seat.hand[0]
  const targets = legalTargets(state, seat.id)
  const needsTarget = CARD_DEFS.find((d) => d.kind === card.kind)!.targeting === 'player'
  return play(seat.id, card.id, needsTarget ? targets[0] : undefined)
}

function playOut(state: GameState, step: (s: GameState, i: number) => GameState): GameState {
  let s = state
  for (let i = 0; i < 1000 && s.phase.kind !== 'over'; i++) s = step(s, i)
  return s
}

describe('whole games', () => {
  test('input state is never mutated', () => {
    const state = freezeDeep(newGame(ids(5), SEED, T0))
    const snapshot = JSON.parse(JSON.stringify(state))
    ok(applyAction(state, firstLegalPlay(state), T0 + 1))
    advance(state, T0 + 20 * turnMs)
    expect(state).toEqual(snapshot)
  })

  test('the same seed and actions give the same state', () => {
    const run = () =>
      playOut(newGame(ids(5), [9, 8, 7, 6], T0), (s, i) =>
        i % 3 === 2
          ? advance(s, s.phase.kind === 'play' ? s.phase.deadline : 0)
          : ok(applyAction(s, firstLegalPlay(s), T0 + i)),
      )
    const a = run()
    expect(a.phase.kind).toBe('over')
    expect(a).toEqual(run())
  })

  test.each([3, 8])('a %i-player game always finishes', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      const end = playOut(newGame(ids(players), [seed, 1, 2, 3], T0), (s, i) =>
        ok(applyAction(s, firstLegalPlay(s), T0 + i * 1000)),
      )
      expect(end.phase.kind).toBe('over')
      if (end.phase.kind !== 'over') continue
      const finished = end.finishOrder.flat()
      const everyone = [...finished, ...(end.phase.tie ? [] : end.phase.winners)]
      expect(everyone.sort()).toEqual(ids(players).sort())
      expect(end.drawPile).toEqual([])
      expect(end.discard.length + end.seats.reduce((n, s) => n + s.hand.length, 0)).toBe(
        players * 13,
      )
    }
  })

  test.each([3, 8])('a %i-player game left to its timers finishes too', (players) => {
    const end = playOut(newGame(ids(players), [players, 4, 4, 4], T0), (s) =>
      s.phase.kind === 'play' ? advance(s, s.phase.deadline) : s,
    )
    expect(end.phase.kind).toBe('over')
  })
})
