import { CARD_DEFS, isCancelCard } from './cards'
import type { Card } from './deck'
import { advance, applyAction, legalTargets, newGame } from './engine'
import type { Effect } from './cards'
import type {
  ActionResult,
  AlibiAction,
  ChooseAction,
  GameState,
  Phase,
  PlayAction,
  Seat,
  SetAwayAction,
} from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { HEARTBEAT_MS } from '../live/liveRoom'

const T0 = 1_000_000
const SEED = [1, 2, 3, 4]
const { turnMs, windowMs, botDelayMs } = DEFAULT_GAME_CONFIG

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

// Plays, checks the window opened, and lets it close with no Alibi.
function resolved(state: GameState, action: PlayAction, now: number): GameState {
  const opened = ok(applyAction(state, action, now))
  expect(opened.phase).toMatchObject({ kind: 'window', alibis: [], deadline: now + windowMs })
  return advance(opened, now + windowMs)
}

// Plays windowMs before `at`, so the card resolves exactly at `at`.
function settled(state: GameState, action: PlayAction, at: number): GameState {
  return resolved(state, action, at - windowMs)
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

  // The browser forgives an unknown kind; the engine must not.
  test('a card of an unknown kind throws, whether played or played when time runs out', () => {
    const state = table([cards('no-such-kind', 2), b, c])
    const [card] = state.seats[0].hand
    expect(() => applyAction(state, play('p0', card.id), T0)).toThrow('Unknown card kind')
    expect(() => applyAction(state, play('p0', card.id, 'p1'), T0)).toThrow('Unknown card kind')
    expect(() => advance(state, T0 + turnMs)).toThrow('Unknown card kind')
  })
})

describe('turns', () => {
  test('a played card goes to the discard pile and the next seat draws from the top', () => {
    const pile = cards(SELF, 3)
    const state = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0, pile)
    const played = state.seats[0].hand[0]
    const after = resolved(state, play('p0', played.id), T0 + 10)
    expect(after.discard).toEqual([played])
    expect(hand(after, 0)).toEqual([state.seats[0].hand[1].id])
    expect(hand(after, 1)).toEqual([...hand(state, 1), pile[0].id])
    expect(after.drawPile).toEqual(pile.slice(1))
    expect(after.turn).toEqual({ seat: 1, playsLeft: 1 })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 10 + windowMs + turnMs })
    expect(after.log).toEqual([
      { at: T0 + 10, type: 'play', seat: 'p0', card: played },
      { at: T0 + 10 + windowMs, type: 'turn', seat: 'p1', drew: true },
    ])
  })

  test('the turn passes clockwise, wraps around and skips seats that are out', () => {
    const state = table([cards(SELF, 3), [], cards(SELF, 3), cards(SELF, 3)], 0)
    let s = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(s.turn.seat).toBe(2)
    s = resolved(s, play('p2', s.seats[2].hand[0].id), T0)
    expect(s.turn.seat).toBe(3)
    s = resolved(s, play('p3', s.seats[3].hand[0].id), T0)
    expect(s.turn.seat).toBe(0)
  })

  test('drawing stops when the pile is empty', () => {
    const state = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0, [])
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.log[1]).toEqual({ at: T0 + windowMs, type: 'turn', seat: 'p1', drew: false })
  })

  test('a seat with plays left plays again with a fresh deadline', () => {
    const base = table([cards(SELF, 3), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = { ...base, turn: { seat: 0, playsLeft: 2 } }
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0 + 5)
    expect(after.turn).toEqual({ seat: 0, playsLeft: 1 })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 5 + windowMs + turnMs })
    expect(after.seats[0].hand).toHaveLength(2)
  })

  test('a turn start clears the shield and uses waiting extra plays', () => {
    const base = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 'p1' ? { ...s, shielded: true, extraPlays: 1 } : s)),
    }
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.turn).toEqual({ seat: 1, playsLeft: 2 })
    expect(after.seats[1]).toMatchObject({ shielded: false, extraPlays: 0 })
  })

  test('an away seat gets the bot delay instead of a full turn', () => {
    const base = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 'p1' ? { ...s, away: true } : s)),
    }
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + windowMs + botDelayMs })
  })
})

describe('going out and winning', () => {
  test('a seat that plays its last card goes out and the turn moves on', () => {
    const state = table([cards(SELF, 1), cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.seats[0].out).toBe(true)
    expect(after.finishOrder).toEqual([['p0']])
    expect(after.turn.seat).toBe(1)
    expect(after.log).toContainEqual({ at: T0 + windowMs, type: 'out', seats: ['p0'] })
  })

  test('a seat with plays left that goes out does not play again', () => {
    const base = table([cards(SELF, 1), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = { ...base, turn: { seat: 0, playsLeft: 2 } }
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.turn).toEqual({ seat: 1, playsLeft: 1 })
  })

  test('the last seat still in wins', () => {
    const state = table([cards(SELF, 1), [], cards(SELF, 2)], 0)
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.phase).toEqual({ kind: 'over', winners: ['p2'], tie: false })
    expect(after.finishOrder).toEqual([['p0']])
    expect(after.log.at(-1)).toEqual({
      at: T0 + windowMs,
      type: 'over',
      winners: ['p2'],
      tie: false,
    })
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
    const after = resolved(
      { ...state, finishOrder: [['p1']] },
      play('p0', state.seats[0].hand[0].id),
      T0,
    )
    expect(after.finishOrder).toEqual([['p1'], ['p0', 'p3']])
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + windowMs + turnMs })
    expect(after.turn.seat).toBe(2)
  })

  test('when the last seats empty together they tie', () => {
    const state = withEmptyButIn(table([cards(SELF, 1), [], []], 0), 'p2')
    const after = resolved(
      { ...state, finishOrder: [['p1']] },
      play('p0', state.seats[0].hand[0].id),
      T0,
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
    const state = table([cards(SELF, 3), cards(SELF, 3), cards(SELF, 3), cards(SELF, 3)], 0)
    const step = turnMs + windowMs
    const after = advance(state, T0 + 3 * step + 5)
    const autos = after.log.filter((e) => e.type === 'play')
    expect(autos).toHaveLength(3)
    expect(autos.map((e) => e.at)).toEqual([0, 1, 2].map((k) => T0 + turnMs + k * step))
    for (const entry of autos) expect(entry).toMatchObject({ auto: true })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 3 * step + turnMs })
    expect(after.discard).toHaveLength(3)
    expect(after.seats.map((s) => s.away)).toEqual([true, true, true, false])
  })

  function roundAfterTimeout(back?: number): { state: GameState; opened: number } {
    const state = table([cards(SELF, 3), cards(SELF, 3), cards(SELF, 3)], 0)
    let s = advance(state, T0 + turnMs)
    expect(s.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    expect(s.seats.map((seat) => seat.away)).toEqual([true, false, false])
    if (back !== undefined) s = ok(applyAction(s, away('p0', false), back))
    let at = T0 + turnMs + windowMs
    s = advance(s, at)
    expect(s.phase).toEqual({ kind: 'play', deadline: at + turnMs })
    for (const seat of [1, 2]) {
      s = resolved(s, play(`p${seat}`, hand(s, seat)[0]), at + 1)
      at += 1 + windowMs
    }
    expect(s.turn.seat).toBe(0)
    return { state: s, opened: at }
  }

  test('a seat whose whole turn ran out is marked away and played after the bot delay', () => {
    const { state, opened } = roundAfterTimeout()
    expect(state.phase).toEqual({ kind: 'play', deadline: opened + botDelayMs })
    const next = advance(state, opened + botDelayMs)
    expect(next.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    expect(next.seats[0].away).toBe(true)
  })

  test('a seat marked back after a missed turn gets the full turn next time', () => {
    const { state, opened } = roundAfterTimeout(T0 + turnMs + 1)
    expect(state.seats[0].away).toBe(false)
    expect(state.phase).toEqual({ kind: 'play', deadline: opened + turnMs })
  })

  test('a seat back during its bot delay is marked again, and its next heartbeat clears that in the window', () => {
    const { state, opened } = roundAfterTimeout()
    const back = ok(applyAction(state, away('p0', false), opened + 500))
    expect(back.phase).toEqual(state.phase)
    const played = advance(back, opened + botDelayMs)
    expect(played.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    expect(played.seats[0].away).toBe(true)
    const windowEnd = opened + botDelayMs + windowMs
    expect(played.phase).toMatchObject({ kind: 'window', deadline: windowEnd })

    expect(HEARTBEAT_MS).toBeLessThan(windowMs)
    const beat = ok(applyAction(played, away('p0', false), opened + botDelayMs + HEARTBEAT_MS))
    expect(beat.seats[0].away).toBe(false)
    let s = advance(beat, windowEnd)
    let at = windowEnd
    for (const seat of [1, 2]) {
      s = resolved(s, play(`p${seat}`, hand(s, seat)[0]), at + 1)
      at += 1 + windowMs
    }
    expect(s.turn.seat).toBe(0)
    expect(s.phase).toEqual({ kind: 'play', deadline: at + turnMs })
  })

  test('a second play in the turn that timed out runs on the bot delay', () => {
    const state: GameState = {
      ...table([cards(SELF, 4), cards(SELF, 3), cards(SELF, 3)], 0),
      turn: { seat: 0, playsLeft: 2 },
    }
    const first = advance(state, T0 + turnMs)
    expect(first.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    const second = advance(first, T0 + turnMs + windowMs)
    expect(second.turn).toEqual({ seat: 0, playsLeft: 1 })
    expect(second.phase).toEqual({ kind: 'play', deadline: T0 + turnMs + windowMs + botDelayMs })
    const done = advance(second, T0 + turnMs + windowMs + botDelayMs)
    expect(done.log.filter((e) => e.type === 'play' && e.seat === 'p0')).toHaveLength(2)
    expect(done.seats[0].away).toBe(true)
  })

  test('an automatic player card picks a legal target', () => {
    const state = table([cards(PLAYER, 2), cards(SELF, 2), []], 0)
    const after = advance(state, T0 + turnMs)
    expect(after.log[0]).toMatchObject({ type: 'play', seat: 'p0', target: 'p1', auto: true })
  })

  test('a late action is judged after the deadline settles', () => {
    const state = newGame(ids(3), SEED, T0)
    const seat = state.seats[state.turn.seat]
    const late = play(seat.id, seat.hand[0].id)
    expect(errorOf(applyAction(state, late, T0 + turnMs))).toBe('wrong-phase')
    expect(errorOf(applyAction(state, late, T0 + turnMs + windowMs))).toBe('not-your-turn')
  })
})

function defOf<T extends Effect['type']>(
  type: T,
): { kind: string; effect: Extract<Effect, { type: T }> } {
  const def = CARD_DEFS.find((d) => d.effect.type === type)!
  return { kind: def.kind, effect: def.effect as Extract<Effect, { type: T }> }
}

const RUMMAGE = defOf('take-chosen')
const SNATCH = defOf('take-random')
const SHAKEDOWN = defOf('collect')
const TORCH = defOf('burn-chosen')
const WATCHDOG = defOf('shield')
const LIE_LOW = defOf('extra-plays')
const ALIBI = defOf('cancel')
const { choiceMs } = DEFAULT_GAME_CONFIG

function patch(state: GameState, seats: Record<string, Partial<Seat>>): GameState {
  return { ...state, seats: state.seats.map((s) => ({ ...s, ...seats[s.id] })) }
}

function choose(seat: string, cardIds: string[]): ChooseAction {
  return { type: 'choose', seat, cardIds }
}

function choiceOf(state: GameState): Extract<Phase, { kind: 'choice' }> {
  if (state.phase.kind !== 'choice') throw new Error(`Expected a choice, got ${state.phase.kind}`)
  return state.phase
}

function allCardIds(state: GameState): string[] {
  return [...state.seats.flatMap((s) => s.hand), ...state.discard, ...state.drawPile]
    .map((c) => c.id)
    .sort()
}

function namesNoMovedCard(state: GameState, moved: string[]): void {
  const logged = JSON.stringify(state.log)
  for (const id of moved) expect(logged).not.toContain(`"${id}"`)
}

describe('take-chosen', () => {
  test('opens a choice for the player to pick from the target, then moves the pick', () => {
    const [mine, theirs] = [cards(RUMMAGE.kind, 2), cards(SELF, RUMMAGE.effect.count + 2)]
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    const opened = settled(state, play('p0', mine[0].id, 'p1'), T0 + 5)
    expect(opened.phase).toEqual({
      kind: 'choice',
      played: { seat: 'p0', card: mine[0], target: 'p1' },
      choices: [{ seat: 'p0', pickFrom: { seat: 'p1' }, count: RUMMAGE.effect.count }],
      deadline: T0 + 5 + choiceMs,
    })
    expect(opened.turn.seat).toBe(0)

    const picked = theirs.slice(0, RUMMAGE.effect.count).map((c) => c.id)
    const after = ok(applyAction(opened, choose('p0', picked), T0 + 9))
    expect(hand(after, 0)).toEqual([mine[1].id, ...picked])
    expect(hand(after, 1)).toEqual(theirs.slice(RUMMAGE.effect.count).map((c) => c.id))
    expect(after.log).toContainEqual({
      at: T0 + 9,
      type: 'took',
      seat: 'p0',
      from: 'p1',
      count: picked.length,
    })
    expect(after.turn.seat).toBe(1)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 9 + turnMs })
    namesNoMovedCard(after, picked)
  })

  test('a target holding count or fewer hands them all over with no choice', () => {
    const mine = cards(RUMMAGE.kind, 2)
    const theirs = cards(SELF, RUMMAGE.effect.count)
    const state = table([mine, theirs, cards(SELF, 2), cards(SELF, 2)], 0)
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(after.phase.kind).toBe('play')
    expect(hand(after, 0)).toEqual([mine[1].id, ...theirs.map((c) => c.id)])
    expect(after.finishOrder).toEqual([['p1']])
  })

  test('a target with no cards at resolution gives nothing and goes out', () => {
    const mine = cards(RUMMAGE.kind, 2)
    const state = patch(table([mine, [], cards(SELF, 2), cards(SELF, 2)], 0), {
      p1: { out: false },
    })
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(after.phase.kind).toBe('play')
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.finishOrder).toEqual([['p1']])
  })
})

describe('take-random', () => {
  const count = SNATCH.effect.count

  test.each([count + 2, count, Math.max(1, count - 1)])(
    'takes min(count, hand) random cards from a target holding %i',
    (held) => {
      const mine = cards(SNATCH.kind, 2)
      const theirs = cards(SELF, held)
      const state = table([mine, theirs, cards(SELF, 2), cards(SELF, 2)], 0, [])
      const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
      const taken = Math.min(count, held)
      const gained = hand(after, 0).slice(1)
      expect(gained).toHaveLength(taken)
      expect([...gained, ...hand(after, 1)].sort()).toEqual(theirs.map((c) => c.id).sort())
      expect(after.log).toContainEqual({
        at: T0,
        type: 'took',
        seat: 'p0',
        from: 'p1',
        count: taken,
      })
      expect(after.seats[1].out).toBe(taken === held)
      expect(allCardIds(after)).toEqual(allCardIds(state))
      namesNoMovedCard(after, gained)
      expect(settled(state, play('p0', mine[0].id, 'p1'), T0)).toEqual(after)
    },
  )

  test('different seeds take different cards', () => {
    const mine = cards(SNATCH.kind, 2)
    const theirs = cards(SELF, 6)
    const base = table([mine, theirs, cards(SELF, 2)], 0)
    const taken = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const state = { ...base, rng: newGame(ids(3), [i, 5, 5, 5], T0).rng }
        return hand(settled(state, play('p0', mine[0].id, 'p1'), T0), 0).join()
      }),
    )
    expect(taken.size).toBeGreaterThan(1)
  })

  test('a target with no cards at resolution gives nothing', () => {
    const mine = cards(SNATCH.kind, 2)
    const state = patch(table([mine, [], cards(SELF, 2)], 0), { p1: { out: false } })
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.log.some((e) => e.type === 'took')).toBe(false)
    expect(after.finishOrder).toEqual([['p1']])
  })
})

describe('collect', () => {
  const each = SHAKEDOWN.effect.each

  test('every other seat that is in, unshielded and holding a card gives, all at once', () => {
    const mine = cards(SHAKEDOWN.kind, 1)
    const state = patch(
      table([mine, cards(SELF, each + 2), cards(SELF, 3), [], cards(SELF, 1)], 0),
      { p2: { shielded: true } },
    )
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(choiceOf(opened).choices).toEqual([{ seat: 'p1', pickFrom: 'own-hand', count: each }])
    const fromP4 = hand(state, 4)
    expect(hand(opened, 4)).toEqual([])

    const fromP1 = hand(opened, 1).slice(0, each)
    expect(errorOf(applyAction(opened, choose('p4', fromP4), T0 + 1))).toBe('not-your-choice')
    const after = ok(applyAction(opened, choose('p1', fromP1), T0 + 2))
    expect(hand(after, 0)).toEqual([...fromP4, ...fromP1])
    expect(after.seats[0].out).toBe(false)
    expect(hand(after, 2)).toEqual(hand(state, 2))
    expect(after.log.filter((e) => e.type === 'took')).toEqual([
      { at: T0, type: 'took', seat: 'p0', from: 'p4', count: fromP4.length },
      { at: T0 + 2, type: 'took', seat: 'p0', from: 'p1', count: each },
    ])
    expect(after.finishOrder).toEqual([['p4']])
    namesNoMovedCard(after, [...fromP1, ...fromP4])
  })

  test('a shielded player still collects', () => {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = patch(table([mine, cards(SELF, 3), cards(SELF, 3)], 0), {
      p0: { shielded: true },
    })
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(choiceOf(opened).choices.map((c) => c.seat)).toEqual(['p1', 'p2'])
  })

  test('with every other seat shielded nobody chooses and the turn moves on at once', () => {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = patch(table([mine, cards(SELF, 3), cards(SELF, 3)], 0), {
      p1: { shielded: true },
      p2: { shielded: true },
    })
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + turnMs })
    expect(after.turn.seat).toBe(1)
    expect(hand(after, 0)).toEqual([mine[1].id])
  })

  test('givers who empty their hands go out together, and can tie', () => {
    const mine = cards(SHAKEDOWN.kind, 1)
    const state = table([mine, cards(SELF, 1), cards(SELF, 1), cards(SELF, 3)], 0)
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(choiceOf(opened).choices.map((c) => c.seat)).toEqual(['p3'])
    const s = ok(applyAction(opened, choose('p3', hand(opened, 3).slice(0, each)), T0))
    expect(s.finishOrder).toEqual([['p1', 'p2']])
    expect(s.phase.kind).toBe('play')
  })
})

describe('burn-chosen', () => {
  const count = TORCH.effect.count

  test.each([count, 1])('a target holding %i (no more than count) burns them all', (held) => {
    const mine = cards(TORCH.kind, 2)
    const theirs = cards(SELF, held)
    const state = table([mine, theirs, cards(SELF, 2), cards(SELF, 2)], 0)
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(after.phase.kind).toBe('play')
    expect(after.discard).toEqual([mine[0], ...theirs])
    expect(after.log).toContainEqual({ at: T0, type: 'burned', seat: 'p1', cards: theirs })
    expect(after.finishOrder).toEqual([['p1']])
  })

  test('a target holding more picks which to burn', () => {
    const mine = cards(TORCH.kind, 2)
    const theirs = cards(SELF, count + 2)
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    const opened = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(choiceOf(opened).choices).toEqual([{ seat: 'p1', pickFrom: 'own-hand', count }])
    const burned = theirs.slice(1, 1 + count)
    const after = ok(
      applyAction(
        opened,
        choose(
          'p1',
          burned.map((c) => c.id),
        ),
        T0 + 3,
      ),
    )
    expect(hand(after, 1)).toEqual([theirs[0], ...theirs.slice(1 + count)].map((c) => c.id))
    expect(after.discard).toEqual([mine[0], ...burned])
    expect(after.log).toContainEqual({ at: T0 + 3, type: 'burned', seat: 'p1', cards: burned })
    expect(hand(after, 0)).toEqual([mine[1].id])
  })

  test('burning both last hands at once is a tie', () => {
    const mine = cards(TORCH.kind, 1)
    const state = table([mine, [], cards(SELF, Math.min(2, count))], 0)
    const after = settled({ ...state, finishOrder: [['p1']] }, play('p0', mine[0].id, 'p2'), T0)
    expect(after.phase).toEqual({ kind: 'over', winners: ['p0', 'p2'], tie: true })
    expect(after.finishOrder).toEqual([['p1'], ['p0', 'p2']])
  })
})

describe('shield, extra plays and cancel', () => {
  test('a shield blocks being targeted until the next turn starts', () => {
    const state = table(
      [cards(WATCHDOG.kind, 3), cards(RUMMAGE.kind, 3), cards(WATCHDOG.kind, 3)],
      0,
    )
    let s = settled(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(s.seats[0].shielded).toBe(true)
    expect(legalTargets(s, 'p1')).toEqual(['p2'])
    expect(errorOf(applyAction(s, play('p1', hand(s, 1)[0], 'p0'), T0))).toBe('illegal-target')
    s = settled(s, play('p1', hand(s, 1)[0], 'p2'), T0)
    s = ok(applyAction(s, choose('p1', [hand(s, 2)[0]]), T0))
    s = settled(s, play('p2', hand(s, 2)[0]), T0)
    expect(s.turn.seat).toBe(0)
    expect(s.seats[0].shielded).toBe(false)
  })

  test('extra plays do not stack and give that many more plays next turn with one draw', () => {
    const pile = cards(SELF, 6)
    const base = table([cards(LIE_LOW.kind, 4), cards(SELF, 3), cards(SELF, 3)], 0, pile)
    let s: GameState = { ...base, turn: { seat: 0, playsLeft: 2 } }
    s = settled(s, play('p0', hand(s, 0)[0]), T0)
    expect(s.seats[0].extraPlays).toBe(LIE_LOW.effect.plays)
    s = settled(s, play('p0', hand(s, 0)[0]), T0)
    expect(s.seats[0].extraPlays).toBe(LIE_LOW.effect.plays)
    s = settled(s, play('p1', hand(s, 1)[0]), T0)
    s = settled(s, play('p2', hand(s, 2)[0]), T0)
    expect(s.turn).toEqual({ seat: 0, playsLeft: 1 + LIE_LOW.effect.plays })
    expect(s.seats[0].hand).toHaveLength(3)
    s = settled(s, play('p0', hand(s, 0)[0]), T0)
    expect(s.turn).toEqual({ seat: 0, playsLeft: LIE_LOW.effect.plays })
    expect(s.seats[0].hand).toHaveLength(2)
    expect(s.log.filter((e) => e.type === 'turn' && e.seat === 'p0')).toHaveLength(1)
  })

  test('a cancel card played as the turn card does nothing', () => {
    const mine = cards(ALIBI.kind, 2)
    const state = table([mine, cards(SELF, 2), cards(SELF, 2)], 0)
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.seats.map((s) => ({ ...s, hand: [] }))).toEqual(
      state.seats.map((s) => ({ ...s, hand: [] })),
    )
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.discard).toEqual([mine[0]])
  })
})

describe('choose', () => {
  const mine = cards(TORCH.kind, 2)
  const theirs = cards(SELF, TORCH.effect.count + 2)
  const opened = settled(table([mine, theirs, cards(SELF, 4)], 0), play('p0', mine[0].id, 'p1'), T0)
  const good = theirs.slice(0, TORCH.effect.count).map((c) => c.id)

  test('refuses a seat with no open choice', () => {
    expect(errorOf(applyAction(opened, choose('p0', good), T0))).toBe('not-your-choice')
    expect(errorOf(applyAction(opened, choose('p2', good), T0))).toBe('not-your-choice')
    expect(errorOf(applyAction(opened, choose('nobody', good), T0))).toBe('unknown-seat')
  })

  test('refuses the wrong number of cards', () => {
    expect(errorOf(applyAction(opened, choose('p1', good.slice(1)), T0))).toBe('wrong-count')
    expect(errorOf(applyAction(opened, choose('p1', [...good, theirs.at(-1)!.id]), T0))).toBe(
      'wrong-count',
    )
  })

  test('refuses duplicate ids', () => {
    const dup = [good[0], ...good.slice(0, -1)]
    expect(errorOf(applyAction(opened, choose('p1', dup), T0))).toBe('duplicate-card')
  })

  test('refuses a card that is not in the hand it picks from', () => {
    const wrong = [...good.slice(1), mine[1].id]
    expect(errorOf(applyAction(opened, choose('p1', wrong), T0))).toBe('card-not-in-hand')
  })

  test('refuses outside a choice', () => {
    const state = table([mine, theirs, cards(SELF, 4)], 0)
    expect(errorOf(applyAction(state, choose('p1', good), T0))).toBe('wrong-phase')
    const over: GameState = { ...state, phase: { kind: 'over', winners: ['p0'], tie: false } }
    expect(errorOf(applyAction(over, choose('p1', good), T0))).toBe('game-over')
  })

  test('a play is refused during a choice', () => {
    expect(errorOf(applyAction(opened, play('p0', mine[1].id, 'p1'), T0))).toBe('wrong-phase')
  })

  test('never mutates its input', () => {
    const frozen = freezeDeep(structuredClone(opened))
    const snapshot = structuredClone(frozen)
    ok(applyAction(frozen, choose('p1', good), T0 + 1))
    advance(frozen, T0 + 10 * choiceMs)
    expect(frozen).toEqual(snapshot)
  })
})

describe('choice deadlines', () => {
  function shakedownTable(away: string[] = []): GameState {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0)
    return settled(
      patch(state, Object.fromEntries(away.map((id) => [id, { away: true }]))),
      play('p0', mine[0].id),
      T0,
    )
  }

  test('a passed deadline fills every missing pick at random and chains the next deadline', () => {
    const opened = shakedownTable()
    const answered = ok(applyAction(opened, choose('p2', hand(opened, 2).slice(0, 1)), T0 + 10))
    const deadline = T0 + choiceMs
    expect(advance(answered, deadline - 1)).toBe(answered)
    const after = advance(answered, deadline + 3 * turnMs + 5)
    const took = after.log.filter((e) => e.type === 'took')
    expect(took.map((e) => e.at)).toEqual([deadline, deadline, deadline])
    expect(hand(after, 0)).toContain(hand(opened, 2)[0])
    expect(after.log.find((e) => e.type === 'turn' && e.at === deadline)).toMatchObject({
      seat: 'p1',
    })
    expect(advance(answered, deadline + 3 * turnMs + 5)).toEqual(after)
  })

  test('a choice that runs out never marks its choosers away', () => {
    const opened = shakedownTable()
    const after = advance(opened, T0 + choiceMs)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + choiceMs + turnMs })
    expect(after.seats.map((s) => s.away)).toEqual([false, false, false, false])
  })

  test('random picks differ across seeds', () => {
    const opened = shakedownTable()
    const results = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const state = { ...opened, rng: newGame(ids(3), [i, 9, 9, 9], T0).rng }
        return hand(advance(state, T0 + choiceMs), 0).join()
      }),
    )
    expect(results.size).toBeGreaterThan(1)
  })

  test('a choice waiting only on away seats uses the bot delay', () => {
    expect(shakedownTable(['p1', 'p2', 'p3']).phase).toMatchObject({ deadline: T0 + botDelayMs })
    expect(shakedownTable(['p1', 'p2']).phase).toMatchObject({ deadline: T0 + choiceMs })
  })

  test('once everyone here has answered, away picks are filled and the effect finishes', () => {
    const opened = shakedownTable(['p1', 'p3'])
    const after = ok(applyAction(opened, choose('p2', hand(opened, 2).slice(0, 1)), T0 + 20))
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 20 + botDelayMs })
    expect(after.seats[0].hand).toHaveLength(1 + 3 * SHAKEDOWN.effect.each)
  })
})

describe('Alibi windows', () => {
  function alibi(seat: string, cardId: string): AlibiAction {
    return { type: 'alibi', seat, cardId }
  }

  function windowOf(state: GameState): Extract<Phase, { kind: 'window' }> {
    if (state.phase.kind !== 'window') throw new Error(`Expected a window, got ${state.phase.kind}`)
    return state.phase
  }

  // p0 is to play a Snatch at p1; p1 and p2 each hold two Alibis.
  function snatchTable() {
    const mine = cards(SNATCH.kind, 2)
    const theirs = [...cards(ALIBI.kind, 2), ...cards(SELF, 3)]
    const third = [...cards(ALIBI.kind, 2), ...cards(SELF, 2)]
    const state = table([mine, theirs, third], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    return { mine, theirs, third, state, opened }
  }

  test('every play opens a full window, even when nobody holds an Alibi', () => {
    const mine = cards(RUMMAGE.kind, 2)
    const state = table([mine, cards(SELF, 3), cards(SELF, 3)], 0)
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0 + 10))
    expect(opened.phase).toEqual({
      kind: 'window',
      played: { seat: 'p0', card: mine[0], target: 'p1' },
      alibis: [],
      deadline: T0 + 10 + windowMs,
    })
    expect(opened.discard).toEqual([mine[0]])
    expect(hand(opened, 0)).toEqual([mine[1].id])
    expect(hand(opened, 1)).toEqual(hand(state, 1))
    expect(opened.turn).toEqual(state.turn)
    expect(opened.log).toEqual([
      { at: T0 + 10, type: 'play', seat: 'p0', card: mine[0], target: 'p1' },
    ])
  })

  test('the window is full length even when every other seat is away', () => {
    const mine = cards(SELF, 2)
    const state = patch(table([mine, cards(SELF, 3), cards(SELF, 3)], 0), {
      p1: { away: true },
      p2: { away: true },
    })
    const opened = ok(applyAction(state, play('p0', mine[0].id), T0))
    expect(windowOf(opened).deadline).toBe(T0 + windowMs)
  })

  test('an automatic play opens a window counted from the passed deadline', () => {
    const state = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const after = advance(state, T0 + turnMs)
    expect(windowOf(after)).toMatchObject({ alibis: [], deadline: T0 + turnMs + windowMs })
  })

  test('away seats never play an Alibi', () => {
    const state = patch(table([cards(SELF, 2), cards(ALIBI.kind, 2), cards(ALIBI.kind, 2)], 0), {
      p1: { away: true },
      p2: { away: true },
    })
    const after = advance(state, T0 + 5 * turnMs)
    expect(after.log.some((e) => e.type === 'alibi' || e.type === 'cancelled')).toBe(false)
  })

  describe('validation', () => {
    const { theirs, third, state, opened } = snatchTable()

    test('only during a window', () => {
      expect(errorOf(applyAction(state, alibi('p1', theirs[0].id), T0))).toBe('wrong-phase')
      const torch = cards(TORCH.kind, 1)
      const victim = [...cards(ALIBI.kind), ...cards(SELF, 5)]
      const choosing = settled(
        table([torch, victim, cards(SELF, 2)]),
        play('p0', torch[0].id, 'p1'),
        T0,
      )
      expect(choosing.phase.kind).toBe('choice')
      const held = choosing.seats[1].hand.find((c) => c.kind === ALIBI.kind)!
      expect(errorOf(applyAction(choosing, alibi('p1', held.id), T0))).toBe('wrong-phase')
      const over: GameState = { ...opened, phase: { kind: 'over', winners: ['p0'], tie: false } }
      expect(errorOf(applyAction(over, alibi('p1', theirs[0].id), T0))).toBe('game-over')
    })

    test('the seat must exist and still be in', () => {
      expect(errorOf(applyAction(opened, alibi('nobody', theirs[0].id), T0))).toBe('unknown-seat')
      const out = patch(opened, { p1: { out: true } })
      expect(errorOf(applyAction(out, alibi('p1', theirs[0].id), T0))).toBe('seat-out')
    })

    test('the card must be an Alibi in that hand', () => {
      expect(errorOf(applyAction(opened, alibi('p1', third[0].id), T0))).toBe('card-not-in-hand')
      expect(errorOf(applyAction(opened, alibi('p1', 'nope'), T0))).toBe('card-not-in-hand')
      expect(errorOf(applyAction(opened, alibi('p1', theirs.at(-1)!.id), T0))).toBe(
        'not-a-cancel-card',
      )
    })

    test('an Alibi after the window closed is judged against the next phase', () => {
      expect(errorOf(applyAction(opened, alibi('p1', theirs[0].id), T0 + windowMs))).toBe(
        'wrong-phase',
      )
      expect(applyAction(opened, alibi('p1', theirs[0].id), T0 + windowMs - 1).ok).toBe(true)
    })
  })

  test('an Alibi goes face up to the discard pile, is logged and resets the window', () => {
    const { mine, theirs, opened } = snatchTable()
    const after = ok(applyAction(opened, alibi('p1', theirs[0].id), T0 + 6_000))
    expect(after.phase).toEqual({
      kind: 'window',
      played: { seat: 'p0', card: mine[0], target: 'p1' },
      alibis: [{ seat: 'p1', card: theirs[0] }],
      deadline: T0 + 6_000 + windowMs,
    })
    expect(after.discard).toEqual([mine[0], theirs[0]])
    expect(hand(after, 1)).toEqual(theirs.slice(1).map((c) => c.id))
    expect(after.log.at(-1)).toEqual({ at: T0 + 6_000, type: 'alibi', seat: 'p1', card: theirs[0] })
  })

  test('each Alibi resets the deadline from its own time, and the window closes only then', () => {
    const { theirs, third, opened } = snatchTable()
    const one = ok(applyAction(opened, alibi('p1', theirs[0].id), T0 + 6_000))
    const two = ok(applyAction(one, alibi('p2', third[0].id), T0 + 6_000 + windowMs - 1))
    const deadline = T0 + 6_000 + 2 * windowMs - 1
    expect(windowOf(two).deadline).toBe(deadline)
    expect(advance(two, deadline - 1)).toBe(two)
    const closed = advance(two, deadline)
    expect(closed.log.find((e) => e.type === 'took')).toMatchObject({ at: deadline })
    expect(closed.phase).toEqual({ kind: 'play', deadline: deadline + turnMs })
  })

  test('one Alibi cancels the card: no effect, it stays in the discard, the turn moves on', () => {
    const { mine, theirs, state, opened } = snatchTable()
    const one = ok(applyAction(opened, alibi('p2', state.seats[2].hand[0].id), T0 + 100))
    const deadline = T0 + 100 + windowMs
    const after = advance(one, deadline)
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(hand(after, 1)).toEqual(theirs.map((c) => c.id))
    expect(after.discard).toEqual([mine[0], state.seats[2].hand[0]])
    expect(after.log.some((e) => e.type === 'took')).toBe(false)
    expect(after.log.slice(-2)).toEqual([
      { at: deadline, type: 'cancelled', seat: 'p0', card: mine[0] },
      { at: deadline, type: 'turn', seat: 'p1', drew: false },
    ])
    expect(after.phase).toEqual({ kind: 'play', deadline: deadline + turnMs })
  })

  test('two Alibis run the card, three cancel it', () => {
    const { theirs, third, opened } = snatchTable()
    let s = ok(applyAction(opened, alibi('p1', theirs[0].id), T0 + 1))
    s = ok(applyAction(s, alibi('p2', third[0].id), T0 + 2))
    const ran = advance(s, T0 + 2 + windowMs)
    expect(ran.log.some((e) => e.type === 'took')).toBe(true)
    expect(ran.log.some((e) => e.type === 'cancelled')).toBe(false)
    expect(hand(ran, 0)).toHaveLength(1 + SNATCH.effect.count)

    s = ok(applyAction(s, alibi('p1', theirs[1].id), T0 + 3))
    expect(windowOf(s).alibis.map((a) => a.seat)).toEqual(['p1', 'p2', 'p1'])
    const cancelled = advance(s, T0 + 3 + windowMs)
    expect(cancelled.log.some((e) => e.type === 'took')).toBe(false)
    expect(cancelled.log.filter((e) => e.type === 'cancelled')).toHaveLength(1)
    expect(cancelled.discard).toHaveLength(4)
  })

  test('the player can Alibi their own card: a cancelled Watchdog gives no shield', () => {
    const mine = [...cards(WATCHDOG.kind, 1), ...cards(ALIBI.kind, 1), ...cards(SELF, 1)]
    const state = table([mine, cards(RUMMAGE.kind, 2), cards(SELF, 2)], 0)
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p0', mine[1].id), T0 + 1))
    const after = advance(s, T0 + 1 + windowMs)
    expect(after.seats[0].shielded).toBe(false)
    expect(legalTargets(after, 'p1')).toContain('p0')
    expect(hand(after, 0)).toEqual([mine[2].id])
  })

  test('a cancelled Lie Low gives no extra play', () => {
    const mine = cards(LIE_LOW.kind, 2)
    const state = table([mine, [...cards(ALIBI.kind), ...cards(SELF, 2)], cards(SELF, 2)], 0)
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p1', hand(s, 1)[0]), T0))
    s = advance(s, T0 + windowMs)
    expect(s.seats[0].extraPlays).toBe(0)
    s = settled(s, play('p1', hand(s, 1)[0]), T0 + 2 * windowMs)
    s = settled(s, play('p2', hand(s, 2)[0]), T0 + 3 * windowMs)
    expect(s.turn).toEqual({ seat: 0, playsLeft: 1 })
  })

  test('a cancelled card that would open a choice opens none', () => {
    const mine = cards(RUMMAGE.kind, 2)
    const theirs = cards(SELF, RUMMAGE.effect.count + 3)
    const state = table([mine, theirs, [...cards(ALIBI.kind), ...cards(SELF, 2)]], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, alibi('p2', hand(s, 2)[0]), T0))
    const after = advance(s, T0 + windowMs)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + windowMs + turnMs })
    expect(hand(after, 1)).toEqual(theirs.map((c) => c.id))
  })

  test('a target that plays its last card as an Alibi gives nothing and goes out', () => {
    const mine = [...cards(SNATCH.kind, 1), ...cards(ALIBI.kind, 1), ...cards(SELF, 1)]
    const state = table([mine, cards(ALIBI.kind, 1), cards(SELF, 2)], 0)
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, alibi('p1', hand(s, 1)[0]), T0 + 1))
    expect(s.seats[1]).toMatchObject({ hand: [], out: false })
    s = ok(applyAction(s, alibi('p0', mine[1].id), T0 + 2))
    const after = advance(s, T0 + 2 + windowMs)
    expect(after.log.some((e) => e.type === 'took')).toBe(false)
    expect(hand(after, 0)).toEqual([mine[2].id])
    expect(after.finishOrder).toEqual([['p1']])
    expect(after.turn.seat).toBe(2)
  })

  test('an Alibi that empties a hand out of turn puts that seat out after resolution', () => {
    const mine = cards(SELF, 2)
    const state = table([mine, cards(ALIBI.kind, 1), cards(SELF, 2), cards(SELF, 2)], 0)
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p1', hand(s, 1)[0]), T0))
    expect(s.seats[1].out).toBe(false)
    const after = advance(s, T0 + windowMs)
    expect(after.seats[1].out).toBe(true)
    expect(after.finishOrder).toEqual([['p1']])
    expect(after.log).toContainEqual({ at: T0 + windowMs, type: 'out', seats: ['p1'] })
    expect(after.turn.seat).toBe(2)
  })

  test('when that empties the last two hands at once, they tie', () => {
    const mine = cards(SELF, 1)
    const state = table([mine, cards(ALIBI.kind, 1), []], 0)
    let s = ok(applyAction({ ...state, finishOrder: [['p2']] }, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p1', hand(s, 1)[0]), T0 + 1))
    const after = advance(s, T0 + 1 + windowMs)
    expect(after.phase).toEqual({ kind: 'over', winners: ['p0', 'p1'], tie: true })
    expect(after.finishOrder).toEqual([['p2'], ['p0', 'p1']])
  })

  test('deadlines chain from each passed deadline across a window and then a choice', () => {
    const mine = cards(TORCH.kind, 2)
    const theirs = cards(SELF, TORCH.effect.count + 2)
    const state = table([mine, theirs, cards(SELF, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    const closes = T0 + windowMs
    const picks = closes + choiceMs
    expect(choiceOf(advance(opened, closes)).deadline).toBe(picks)
    const after = advance(opened, picks + turnMs)
    expect(after.log.find((e) => e.type === 'burned')).toMatchObject({ at: picks, seat: 'p1' })
    expect(after.log.find((e) => e.type === 'turn')).toEqual({
      at: picks,
      type: 'turn',
      seat: 'p1',
      drew: false,
    })
    expect(after.log.at(-1)).toMatchObject({ at: picks + turnMs, type: 'play', auto: true })
    expect(windowOf(after).deadline).toBe(picks + turnMs + windowMs)
    expect(advance(opened, picks + turnMs)).toEqual(after)
  })

  test('never mutates its input', () => {
    const { theirs, opened } = snatchTable()
    const frozen = freezeDeep(structuredClone(opened))
    const snapshot = structuredClone(frozen)
    const one = ok(applyAction(frozen, alibi('p1', theirs[0].id), T0 + 1))
    freezeDeep(one)
    const oneSnapshot = structuredClone(one)
    advance(one, T0 + 10 * windowMs)
    advance(frozen, T0 + 10 * windowMs)
    expect(frozen).toEqual(snapshot)
    expect(one).toEqual(oneSnapshot)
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

function firstChoice(state: GameState): ChooseAction {
  const choice = choiceOf(state).choices.find((c) => !c.picked)!
  const from = choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat
  const seat = state.seats.find((s) => s.id === from)!
  return choose(
    choice.seat,
    seat.hand.slice(-choice.count).map((c) => c.id),
  )
}

function firstAlibi(state: GameState): AlibiAction | undefined {
  for (const seat of state.seats) {
    const card = seat.out ? undefined : seat.hand.find((c) => isCancelCard(c.kind))
    if (card) return { type: 'alibi', seat: seat.id, cardId: card.id }
  }
  return undefined
}

// Windows take 0, 1 or 2 Alibis in turn, so whole games see cards both cancelled and run.
function act(state: GameState, now: number): GameState {
  if (state.phase.kind === 'window') {
    const wanted = state.log.filter((e) => e.type === 'play').length % 3
    const alibi = state.phase.alibis.length < wanted ? firstAlibi(state) : undefined
    return alibi ? ok(applyAction(state, alibi, now)) : advance(state, state.phase.deadline)
  }
  return ok(
    applyAction(
      state,
      state.phase.kind === 'choice' ? firstChoice(state) : firstLegalPlay(state),
      now,
    ),
  )
}

function deadlineOf(state: GameState): number {
  return 'deadline' in state.phase ? state.phase.deadline : 0
}

function playOut(state: GameState, step: (s: GameState, i: number) => GameState): GameState {
  let s = state
  for (let i = 0; i < 2000 && s.phase.kind !== 'over'; i++) s = step(freezeDeep(s), i)
  return s
}

function expectFinished(end: GameState, players: number): void {
  expect(end.phase.kind).toBe('over')
  if (end.phase.kind !== 'over') return
  const finished = end.finishOrder.flat()
  const everyone = [...finished, ...(end.phase.tie ? [] : end.phase.winners)]
  expect(everyone.sort()).toEqual(ids(players).sort())
  expect(allCardIds(end)).toHaveLength(players * 13)
  expect(new Set(allCardIds(end)).size).toBe(players * 13)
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
        i % 3 === 2 ? advance(s, deadlineOf(s)) : act(s, T0 + i),
      )
    const a = run()
    expect(a.phase.kind).toBe('over')
    expect(a).toEqual(run())
  })

  test.each([3, 8])('a %i-player game always finishes', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      const end = playOut(newGame(ids(players), [seed, 1, 2, 3], T0), (s, i) =>
        act(s, T0 + i * 1000),
      )
      expectFinished(end, players)
    }
  })

  test.each([3, 8])('a %i-player game left to its timers finishes too', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      const end = playOut(newGame(ids(players), [players, seed, 4, 4], T0), (s) =>
        advance(s, deadlineOf(s)),
      )
      expectFinished(end, players)
    }
  })

  test.each([3, 8])('a %i-player game with Alibis in its windows finishes', (players) => {
    let alibis = 0
    let cancelled = 0
    for (let seed = 0; seed < 8; seed++) {
      const end = playOut(newGame(ids(players), [seed, 3, players, 5], T0), (s, i) =>
        act(s, T0 + i * 100),
      )
      expectFinished(end, players)
      alibis += end.log.filter((e) => e.type === 'alibi').length
      cancelled += end.log.filter((e) => e.type === 'cancelled').length
    }
    expect(alibis).toBeGreaterThan(0)
    expect(cancelled).toBeGreaterThan(0)
  })

  test.each([3, 8])('a %i-player game mixing choices and timers finishes', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      let effects = 0
      const end = playOut(newGame(ids(players), [seed, seed, 7, 1], T0), (s, i) => {
        if (s.phase.kind === 'choice') effects++
        return (i + seed) % 4 === 0 ? advance(s, deadlineOf(s)) : act(s, deadlineOf(s) - 1)
      })
      expectFinished(end, players)
      expect(effects).toBeGreaterThan(0)
      expect(end.log.some((e) => e.type === 'took')).toBe(true)
    }
  })
})

function away(seat: string, value = true): SetAwayAction {
  return { type: 'setAway', seat, away: value }
}

describe('setAway', () => {
  const base = table([cards(SELF, 3), cards(SELF, 3), cards(SELF, 3)], 0)

  test('validation', () => {
    expect(errorOf(applyAction(base, away('nobody'), T0))).toBe('unknown-seat')
    const over: GameState = { ...base, phase: { kind: 'over', winners: ['p0'], tie: false } }
    expect(errorOf(applyAction(over, away('p1'), T0))).toBe('game-over')
    const bad = { type: 'setAway', seat: 'p1', away: 'yes' } as unknown as SetAwayAction
    expect(errorOf(applyAction(base, bad, T0))).toBe('unknown-action')
  })

  test('marks and unmarks a seat, and an out seat may be marked', () => {
    const marked = ok(applyAction(base, away('p1'), T0))
    expect(marked.seats.map((s) => s.away)).toEqual([false, true, false])
    expect(ok(applyAction(marked, away('p1', false), T0)).seats[1].away).toBe(false)
    const out = patch(base, { p2: { out: true, hand: [] } })
    const after = ok(applyAction(out, away('p2'), T0))
    expect(after.seats[2]).toMatchObject({ out: true, away: true })
    expect(after.phase).toEqual(out.phase)
  })

  test('setting the same value again changes nothing', () => {
    expect(ok(applyAction(base, away('p1', false), T0))).toBe(base)
    const marked = ok(applyAction(base, away('p1'), T0))
    expect(ok(applyAction(marked, away('p1'), T0 + 5))).toEqual(marked)
  })

  test('settles passed deadlines first', () => {
    const after = ok(applyAction(base, away('p0'), T0 + turnMs))
    expect(after.phase).toMatchObject({ kind: 'window', deadline: T0 + turnMs + windowMs })
    expect(after.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
  })

  test('marking the turn seat away shortens its play deadline', () => {
    const after = ok(applyAction(base, away('p0'), T0 + 100))
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 100 + botDelayMs })
    const late = ok(applyAction(base, away('p0'), T0 + turnMs - botDelayMs + 1))
    expect(late.phase).toEqual({ kind: 'play', deadline: T0 + turnMs })
  })

  test('marking another seat away during a play changes no deadline', () => {
    expect(ok(applyAction(base, away('p1'), T0 + 100)).phase).toEqual(base.phase)
  })

  test('marking away during a window never changes its deadline', () => {
    const opened = ok(applyAction(base, play('p0', hand(base, 0)[0]), T0))
    let s = ok(applyAction(opened, away('p0'), T0 + 10))
    s = ok(applyAction(s, away('p1'), T0 + 20))
    s = ok(applyAction(s, away('p2'), T0 + 30))
    expect(s.phase).toEqual(opened.phase)
  })

  test('marking away the last chooser who is here finishes the choice at once', () => {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = patch(table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0), {
      p1: { away: true },
      p3: { away: true },
    })
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(opened.phase).toMatchObject({ kind: 'choice', deadline: T0 + choiceMs })
    const after = ok(applyAction(opened, away('p2'), T0 + 30))
    expect(hand(after, 0)).toHaveLength(1 + 3 * SHAKEDOWN.effect.each)
    expect(after.log.filter((e) => e.type === 'took').map((e) => e.at)).toEqual([
      T0 + 30,
      T0 + 30,
      T0 + 30,
    ])
    expect(after.turn.seat).toBe(1)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 30 + botDelayMs })
  })

  test('marking away a player who is choosing from a target finishes at once', () => {
    const [mine, theirs] = [cards(RUMMAGE.kind, 2), cards(SELF, RUMMAGE.effect.count + 2)]
    const opened = settled(
      table([mine, theirs, cards(SELF, 2)], 0, []),
      play('p0', mine[0].id, 'p1'),
      T0,
    )
    const after = ok(applyAction(opened, away('p0'), T0 + 40))
    expect(hand(after, 0)).toHaveLength(1 + RUMMAGE.effect.count)
    expect(hand(after, 1)).toHaveLength(2)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 40 + turnMs })
  })

  test('marking away during a choice that still waits on someone here changes nothing else', () => {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0)
    const opened = settled(state, play('p0', mine[0].id), T0)
    let after = ok(applyAction(opened, away('p1'), T0 + 30))
    after = ok(applyAction(after, away('p0'), T0 + 31))
    expect(after.phase).toEqual(opened.phase)
    expect(after.rng).toEqual(opened.rng)
    expect(after.seats.map((s) => ({ ...s, away: false }))).toEqual(opened.seats)
  })

  test('a choice already waiting only on away seats is not hurried by an unrelated seat', () => {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = patch(table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0), {
      p1: { away: true },
      p2: { away: true },
      p3: { away: true },
    })
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(ok(applyAction(opened, away('p0'), T0 + 1)).phase).toEqual(opened.phase)
  })

  test('coming back never changes the current deadline', () => {
    const shortened = ok(applyAction(base, away('p0'), T0))
    const back = ok(applyAction(shortened, away('p0', false), T0 + 10))
    expect(back.phase).toEqual({ kind: 'play', deadline: T0 + botDelayMs })

    const mine = cards(SHAKEDOWN.kind, 2)
    const choosing = settled(
      patch(table([mine, cards(SELF, 4), cards(SELF, 4)], 0), {
        p1: { away: true },
        p2: { away: true },
      }),
      play('p0', mine[0].id),
      T0,
    )
    expect(choosing.phase).toMatchObject({ deadline: T0 + botDelayMs })
    const returned = ok(applyAction(choosing, away('p1', false), T0 + 5))
    expect(returned.phase).toEqual(choosing.phase)
  })

  test('a seat that comes back mid-turn gets full lengths from the next phase', () => {
    const lieLow: GameState = { ...base, turn: { seat: 0, playsLeft: 2 } }
    const shortened = ok(applyAction(lieLow, away('p0'), T0))
    const played = advance(shortened, T0 + botDelayMs)
    expect(played.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    const back = ok(applyAction(played, away('p0', false), T0 + botDelayMs + 10))
    expect(back.phase).toEqual(played.phase)
    const second = advance(back, T0 + botDelayMs + windowMs)
    expect(second.turn).toEqual({ seat: 0, playsLeft: 1 })
    expect(second.phase).toEqual({ kind: 'play', deadline: T0 + botDelayMs + windowMs + turnMs })
  })

  test('an away seat plays both cards of a Lie Low turn after the bot delay each', () => {
    const state = patch(table([cards(SELF, 4), cards(SELF, 3), cards(SELF, 3)], 2), {
      p0: { away: true, extraPlays: LIE_LOW.effect.plays },
    })
    const started = settled(state, play('p2', hand(state, 2)[0]), T0)
    expect(started.turn).toEqual({ seat: 0, playsLeft: 2 })
    expect(started.phase).toEqual({ kind: 'play', deadline: T0 + botDelayMs })
    const step = botDelayMs + windowMs
    const after = advance(started, T0 + 2 * step)
    const plays = after.log.filter((e) => e.type === 'play' && e.seat === 'p0')
    expect(plays.map((e) => e.at)).toEqual([T0 + botDelayMs, T0 + step + botDelayMs])
    for (const entry of plays) expect(entry).toMatchObject({ auto: true })
    expect(after.turn.seat).toBe(1)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 2 * step + turnMs })
  })

  test('a present player who times out auto-plays at exactly turnMs', () => {
    const state = newGame(ids(4), SEED, T0)
    expect(advance(state, T0 + turnMs - 1)).toBe(state)
    const after = advance(state, T0 + turnMs)
    const seat = state.seats[state.turn.seat].id
    expect(after.log.at(-1)).toMatchObject({ at: T0 + turnMs, type: 'play', seat, auto: true })
    expect(after.phase).toMatchObject({ kind: 'window', deadline: T0 + turnMs + windowMs })
  })

  test('never mutates its input', () => {
    const mine = cards(SHAKEDOWN.kind, 2)
    const state = patch(table([mine, cards(SELF, 4), cards(SELF, 4)], 0), { p2: { away: true } })
    const choosing = freezeDeep(settled(state, play('p0', mine[0].id), T0))
    const windowed = freezeDeep(ok(applyAction(base, play('p0', hand(base, 0)[0]), T0)))
    const playing = freezeDeep(structuredClone(base))
    for (const frozen of [choosing, windowed, playing]) {
      const snapshot = structuredClone(frozen)
      ok(applyAction(frozen, away('p0'), T0 + 1))
      ok(applyAction(frozen, away('p1'), T0 + 1))
      ok(applyAction(frozen, away('p2', false), T0 + 1))
      expect(frozen).toEqual(snapshot)
    }
  })
})

function drive(
  start: GameState,
  plan: Record<number, [string, boolean][]> = {},
): { end: GameState; alibis: number; choices: number } {
  let s = freezeDeep(start)
  let alibis = 0
  let choices = 0
  for (let i = 0; i < 4000 && s.phase.kind !== 'over'; i++) {
    for (const [seat, value] of plan[i] ?? []) {
      s = freezeDeep(ok(applyAction(s, away(seat, value), deadlineOf(s) - 1)))
    }
    if (s.phase.kind === 'over') break
    const before = s.phase
    const deadline = before.deadline
    const isAway = (id: string) => s.seats.find((seat) => seat.id === id)!.away
    let at = deadline
    let next: GameState
    if (before.kind === 'window') {
      const holder = s.seats.find(
        (seat) => !seat.out && !seat.away && seat.hand.some((c) => isCancelCard(c.kind)),
      )
      if (holder && i % 3 === 0 && before.alibis.length < 2) {
        const cardId = holder.hand.find((c) => isCancelCard(c.kind))!.id
        at = deadline - 1
        next = ok(applyAction(s, { type: 'alibi', seat: holder.id, cardId }, at))
        alibis++
      } else next = advance(s, deadline)
    } else if (before.kind === 'choice') {
      const open = before.choices.find((c) => !c.picked && !isAway(c.seat))
      if (open && i % 4 !== 0) {
        const from = s.seats.find(
          (seat) => seat.id === (open.pickFrom === 'own-hand' ? open.seat : open.pickFrom.seat),
        )!
        const picks = from.hand.slice(0, open.count).map((c) => c.id)
        at = deadline - 1
        next = ok(applyAction(s, choose(open.seat, picks), at))
      } else next = advance(s, deadline)
    } else if (isAway(s.seats[s.turn.seat].id) || i % 5 === 0) {
      next = advance(s, deadline)
    } else {
      at = deadline - 1
      next = ok(applyAction(s, firstLegalPlay(s), at))
    }
    s = freezeDeep(next)
    const after = s.phase
    if (after.kind === 'over') break
    if (after.kind === 'choice') choices++
    if (after.kind === before.kind && after.deadline === before.deadline) continue
    expect(after.deadline - at).toBe(phaseLength(s))
  }
  return { end: s, alibis, choices }
}

function phaseLength(state: GameState): number {
  const { config, phase } = state
  const isAway = (id: string) => state.seats.find((seat) => seat.id === id)!.away
  if (phase.kind === 'window') return config.windowMs
  if (phase.kind === 'play') {
    return isAway(state.seats[state.turn.seat].id) ? config.botDelayMs : config.turnMs
  }
  if (phase.kind === 'choice') {
    return phase.choices.every((c) => isAway(c.seat)) ? config.botDelayMs : config.choiceMs
  }
  return 0
}

describe('away players in whole games', () => {
  function allAway(players: number, seed: number[]): GameState {
    let s = newGame(ids(players), seed, T0)
    for (const id of ids(players)) s = ok(applyAction(s, away(id), T0))
    return s
  }

  test.each([3, 8])('a %i-player game where every seat is away finishes quickly', (players) => {
    for (let seed = 0; seed < 4; seed++) {
      const { end } = drive(allAway(players, [seed, 5, 5, players]))
      expectFinished(end, players)
      const plays = end.log.filter((e) => e.type === 'play')
      expect(plays.every((e) => e.type === 'play' && e.auto)).toBe(true)
      expect(end.log.some((e) => e.type === 'alibi')).toBe(false)
      const took = end.log.at(-1)!.at - T0
      expect(took).toBeLessThanOrEqual(plays.length * (2 * botDelayMs + windowMs))
      expect(drive(allAway(players, [seed, 5, 5, players])).end).toEqual(end)
    }
  })

  test('a seat that drops mid-game is played for, then plays again once back', () => {
    const { end } = drive(newGame(ids(4), [3, 1, 4, 1], T0), {
      6: [['p1', true]],
      24: [['p1', false]],
    })
    expectFinished(end, 4)
    const mine = end.log.filter((e) => e.type === 'play' && e.seat === 'p1')
    const autos = mine.map((e) => e.type === 'play' && e.auto === true)
    const firstAuto = autos.indexOf(true)
    expect(firstAuto).toBeGreaterThan(-1)
    expect(autos.slice(firstAuto + 1).includes(false)).toBe(true)
  })

  test('a long run of timeouts chains exactly, whether settled at once or step by step', () => {
    const start = newGame(ids(5), [2, 7, 1, 8], T0)
    const until = T0 + 40 * (turnMs + windowMs)
    const atOnce = advance(start, until)
    let stepped = start
    let elapsed = turnMs
    while (stepped.phase.kind !== 'over' && deadlineOf(stepped) <= until) {
      const passed = deadlineOf(stepped)
      expect(passed).toBe(T0 + elapsed)
      stepped = advance(stepped, passed)
      elapsed += phaseLength(stepped)
    }
    expect(stepped).toEqual(atOnce)
    const plays = atOnce.log.filter((e) => e.type === 'play')
    expect(plays.length).toBeGreaterThan(20)
    expect(plays.every((e) => e.type === 'play' && e.auto)).toBe(true)
  })

  test.each([3, 8])('a %i-player game mixing away seats, Alibis and choices finishes', (n) => {
    let alibiCount = 0
    let choiceCount = 0
    let autos = 0
    for (let seed = 0; seed < 6; seed++) {
      const plan: Record<number, [string, boolean][]> = {}
      for (let k = 0; k < 12; k++) {
        const seat = `p${(seed + k) % n}`
        ;(plan[5 + k * 9] ??= []).push([seat, k % 2 === 0])
        ;(plan[9 + k * 9] ??= []).push([`p${(seed + 2 * k) % n}`, k % 3 === 0])
      }
      const { end, alibis, choices } = drive(newGame(ids(n), [seed, n, 2, 9], T0), plan)
      expectFinished(end, n)
      alibiCount += alibis
      choiceCount += choices
      autos += end.log.filter((e) => e.type === 'play' && e.auto).length
    }
    expect(alibiCount).toBeGreaterThan(0)
    expect(choiceCount).toBeGreaterThan(0)
    expect(autos).toBeGreaterThan(0)
  })
})
