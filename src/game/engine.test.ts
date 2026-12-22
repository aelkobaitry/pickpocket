import { CARD_DEFS, isCancelCard } from './cards'
import type { Effect, Rarity } from './cards'
import type { Card, DeckList } from './deck'
import { DeckError } from './deck'
import { advance, applyAction, isCurrentGame, legalTargets, newGame } from './engine'
import type {
  ActionResult,
  AlibiAction,
  CardChoice,
  ChooseAction,
  GameState,
  Phase,
  PickRarityAction,
  PlayAction,
  Seat,
  SetAwayAction,
} from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { blindChoices, pickLeftmost } from '../test/blindPicks'
import { viewFor } from './view'

const T0 = 1_000_000
const SEED = [1, 2, 3, 4]
const { turnMs, firstTurnMs, windowMs, botDelayMs, ownChoiceMs } = DEFAULT_GAME_CONFIG

const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 4]))
const DECK_TOTAL = CARD_DEFS.length * 4
const PLAYER = CARD_DEFS.find((d) => d.targeting === 'player')!.kind
// Filler cards: a Dual Wield played alone does nothing, so playing one moves no cards.
const SELF = CARD_DEFS.find((d) => d.effect.type === 'double')!.kind
const CANCEL = CARD_DEFS.find((d) => d.targeting === 'card')!.kind

function ids(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `p${i}`)
}

let nextCard = 0
function cards(kind: string, n = 1): Card[] {
  return Array.from({ length: n }, () => ({ id: `t${++nextCard}`, kind }))
}

function table(hands: Card[][], turn = 0, drawPile: Card[] = cards(SELF, 5)): GameState {
  const base = newGame(ids(hands.length), SEED, T0, DECK)
  return {
    ...base,
    // A table mid-game: every seat has had its first, longer turn.
    seats: base.seats.map((s, i) => ({
      ...s,
      hand: hands[i],
      out: hands[i].length === 0,
      firstTurnOver: true,
    })),
    drawPile,
    turn: { seat: turn, bonusPlays: 0 },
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

// Plays, checks the window opened, and lets it close with no Decoy Trap.
function resolved(state: GameState, action: PlayAction, now: number): GameState {
  const opened = ok(applyAction(state, action, now))
  expect(opened.phase).toMatchObject({ kind: 'window', alibis: [], deadline: now + windowMs })
  return pickLeftmost(advance(opened, now + windowMs), now + windowMs)
}

// Closes the window and leaves any face-down pick open.
function unpicked(state: GameState, action: PlayAction, at: number): GameState {
  return advance(ok(applyAction(state, action, at - windowMs)), at)
}

// Lets an open choice run out, so the engine picks at random.
function timedOut(state: GameState): GameState {
  if (state.phase.kind !== 'choice') throw new Error(`Expected a choice, got ${state.phase.kind}`)
  return advance(state, state.phase.deadline)
}

// Plays windowMs before `at`, so the card resolves exactly at `at`.
function settled(state: GameState, action: PlayAction, at: number): GameState {
  return resolved(state, action, at - windowMs)
}

function spots(seat: string, places: number[][]) {
  return { type: 'choose' as const, seat, spots: places }
}

function errorOf(result: ActionResult): string | undefined {
  return result.ok ? undefined : result.error
}

function hand(state: GameState, seat: number): string[] {
  return state.seats[seat].hand.map((c) => c.id)
}

describe('newGame', () => {
  test('deals 7 each and the first seat has drawn its turn card', () => {
    const state = newGame(ids(4), SEED, T0, DECK)
    const first = state.turn.seat
    state.seats.forEach((s, i) => expect(s.hand).toHaveLength(i === first ? 8 : 7))
    expect(state.drawPile).toHaveLength(12 - 1)
    expect(state.rules).toBe(7)
    expect(state.discard).toEqual([])
    expect(state.turn.bonusPlays).toBe(0)
    expect(state.phase).toEqual({ kind: 'play', deadline: T0 + firstTurnMs })
    expect(state.log).toEqual([{ at: T0, type: 'turn', seat: `p${first}`, drew: true }])
  })

  test('the first seat varies across seeds', () => {
    const firsts = new Set(
      Array.from({ length: 30 }, (_, i) => newGame(ids(5), [i, 7, 7, 7], T0, DECK).turn.seat),
    )
    expect(firsts.size).toBeGreaterThan(2)
  })

  test('is repeatable from the seed', () => {
    expect(newGame(ids(6), SEED, T0, DECK)).toEqual(newGame(ids(6), SEED, T0, DECK))
  })

  test('refuses duplicate or empty seat ids and bad player counts', () => {
    expect(() => newGame(['a', 'a', 'b'], SEED, T0, DECK)).toThrow(RangeError)
    expect(() => newGame(['a', '', 'b'], SEED, T0, DECK)).toThrow(RangeError)
    expect(() => newGame(ids(1), SEED, T0, DECK)).toThrow(RangeError)
    expect(() => newGame(ids(7), SEED, T0, DECK)).toThrow(RangeError)
    expect(newGame(ids(2), SEED, T0, DECK).seats).toHaveLength(2)
  })

  test('deals 12 to the pile and sets the rest aside, whatever the player count', () => {
    for (const players of [2, 3, 4, 5, 6]) {
      const state = newGame(ids(players), SEED, T0, DECK)
      const total = Object.values(DECK).reduce((a, b) => a + b, 0)
      const held = state.seats.reduce((sum, s) => sum + s.hand.length, 0)
      expect(held + state.drawPile.length).toBe(Math.min(total, players * 7 + 12))
      expect(new Set(allCardIds(state)).size).toBe(held + state.drawPile.length)
    }
  })

  test('a small deck gives the pile what is left, and one too small to deal is refused', () => {
    const exact: DeckList = { [SELF]: 20, [PLAYER]: 1 }
    const state = newGame(ids(3), SEED, T0, exact)
    expect(state.drawPile).toEqual([])
    expect(state.seats.map((s) => s.hand.length).sort()).toEqual([7, 7, 7])
    const short = newGame(ids(3), SEED, T0, { [SELF]: 20, [PLAYER]: 5 })
    expect(short.drawPile).toHaveLength(4 - 1)
    expect(() => newGame(ids(3), SEED, T0, { [SELF]: 20 })).toThrow(DeckError)
    expect(() => newGame(ids(3), SEED, T0, { [SELF]: 20 })).toThrow(
      'The deck has 20 cards, but dealing 7 to 3 players needs 21.',
    )
  })

  test('deals only the cards the deck lists, in their counts', () => {
    const deck: DeckList = { [SELF]: 14, [PLAYER]: 14, [CANCEL]: 0 }
    const state = newGame(ids(3), SEED, T0, deck)
    const kinds = [...state.seats.flatMap((s) => s.hand), ...state.drawPile].map((c) => c.kind)
    expect(kinds).toHaveLength(28)
    expect(kinds.filter((k) => k === SELF)).toHaveLength(14)
    expect(kinds.filter((k) => k === PLAYER)).toHaveLength(14)
  })

  test('takes config overrides', () => {
    const state = newGame(ids(3), SEED, T0, DECK, { firstTurnMs: 5_000, turnMs: 9_000 })
    expect(state.phase).toEqual({ kind: 'play', deadline: T0 + 5_000 })
    expect(state.config.turnMs).toBe(9_000)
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
    expect(after.turn).toEqual({ seat: 1, bonusPlays: 0 })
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

  test('a turn start clears the shield and any extra plays', () => {
    const base = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 'p1' ? { ...s, shielded: true } : s)),
    }
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.turn).toEqual({ seat: 1, bonusPlays: 0 })
    expect(after.seats[1]).toMatchObject({ shielded: false })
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

describe('first turns', () => {
  test('lengths: a first turn is 2 minutes, a later one 1 minute', () => {
    expect(firstTurnMs).toBe(120_000)
    expect(turnMs).toBe(60_000)
  })

  test("each seat's first turn gets firstTurnMs, and its later turns turnMs", () => {
    let s = newGame(ids(3), SEED, T0, { [SELF]: 40 })
    const first = s.turn.seat
    let at = T0
    for (let k = 0; k < 3; k++) {
      expect(s.phase).toEqual({ kind: 'play', deadline: at + firstTurnMs })
      const seat = s.seats[s.turn.seat]
      s = resolved(s, play(seat.id, seat.hand[0].id), at + 5)
      at += 5 + windowMs
    }
    expect(s.turn.seat).toBe(first)
    expect(s.phase).toEqual({ kind: 'play', deadline: at + turnMs })
    expect(s.seats.every((seat) => seat.firstTurnOver)).toBe(true)
  })

  test('an optional play in a first turn gets turnMs', () => {
    const state: GameState = {
      ...patch(table([cards(SELF, 3), cards(SELF, 2), cards(SELF, 2)], 0), {
        p0: { firstTurnOver: false },
      }),
      turn: { seat: 0, bonusPlays: 1 },
    }
    const after = resolved(state, play('p0', hand(state, 0)[0]), T0)
    expect(after.phase).toEqual({
      kind: 'play',
      deadline: T0 + windowMs + turnMs,
      optional: true,
    })
  })

  test('a skipped first turn is not used up: the next turn the seat starts is its first', () => {
    const state = patch(table([cards(SELF, 3), cards(SELF, 3), cards(SELF, 3)], 0), {
      p1: { firstTurnOver: false, skipNext: true },
    })
    let s = resolved(state, play('p0', hand(state, 0)[0]), T0)
    expect(s.log.map((e) => e.type)).toEqual(['play', 'skipped', 'turn'])
    expect(s.turn.seat).toBe(2)
    expect(s.seats[1].firstTurnOver).toBe(false)
    s = resolved(s, play('p2', hand(s, 2)[0]), T0 + windowMs)
    s = resolved(s, play('p0', hand(s, 0)[0]), T0 + 2 * windowMs)
    expect(s.turn.seat).toBe(1)
    expect(s.phase).toEqual({ kind: 'play', deadline: T0 + 3 * windowMs + firstTurnMs })
  })

  test('an away seat still gets the bot delay on its first turn', () => {
    const state = patch(table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0), {
      p1: { firstTurnOver: false, away: true },
    })
    const after = resolved(state, play('p0', hand(state, 0)[0]), T0)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + windowMs + botDelayMs })
    // The turn played for them counts as their first: back at the table, they get turnMs.
    const played = advance(
      advance(after, T0 + windowMs + botDelayMs),
      T0 + 2 * windowMs + botDelayMs,
    )
    expect(played.seats[1].firstTurnOver).toBe(true)
  })

  test('a first turn that runs out auto-plays at firstTurnMs', () => {
    const state = newGame(ids(3), SEED, T0, { [SELF]: 40 })
    expect(advance(state, T0 + firstTurnMs - 1)).toBe(state)
    const after = advance(state, T0 + firstTurnMs)
    expect(after.log.at(-1)).toMatchObject({ at: T0 + firstTurnMs, type: 'play', auto: true })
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

  test('a seat with an optional play left but no cards ends its turn and goes out', () => {
    const base = table([cards(SELF, 1), cards(SELF, 2), cards(SELF, 2)], 0)
    const state: GameState = { ...base, turn: { seat: 0, bonusPlays: 1 } }
    const after = resolved(state, play('p0', state.seats[0].hand[0].id), T0)
    expect(after.turn).toEqual({ seat: 1, bonusPlays: 0 })
    expect(after.seats[0].out).toBe(true)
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

  test('a seat at 0 cards mid-turn stays in, can be targeted, and goes out when the turn ends', () => {
    const mine = cards(BURGLE.kind, 3)
    const base = table([mine, cards(SELF, BURGLE.effect.count), cards(SELF, 2)], 0, [])
    const state: GameState = { ...base, turn: { seat: 0, bonusPlays: 1 } }
    const emptied = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(emptied.seats[1]).toMatchObject({ hand: [], out: false })
    expect(emptied.phase).toEqual({ kind: 'play', deadline: T0 + turnMs, optional: true })
    expect(legalTargets(emptied, 'p0')).toEqual(['p1', 'p2'])
    expect(emptied.log.some((e) => e.type === 'out')).toBe(false)
    const ended = ok(applyAction(emptied, { type: 'endTurn', seat: 'p0' }, T0 + 5))
    expect(ended.seats[1].out).toBe(true)
    expect(ended.finishOrder).toEqual([['p1']])
    expect(ended.log.slice(-3)).toEqual([
      { at: T0 + 5, type: 'pass', seat: 'p0' },
      { at: T0 + 5, type: 'out', seats: ['p1'] },
      { at: T0 + 5, type: 'turn', seat: 'p2', drew: false },
    ])
  })

  test('a player who empties their hand and gets cards back before the turn ends stays in', () => {
    const mine = cards(SCAVENGE.kind, 1)
    const state = {
      ...table([mine, cards(SELF, 2), cards(SELF, 2)], 0, []),
      discard: cards(SELF, 3),
    }
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.seats[0]).toMatchObject({ out: false })
    expect(after.seats[0].hand).toHaveLength(SCAVENGE.effect.count)
    expect(after.finishOrder).toEqual([])
    expect(after.turn.seat).toBe(1)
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
    const state = newGame(ids(3), SEED, T0, DECK)
    expect(advance(state, T0 + firstTurnMs - 1)).toBe(state)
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

    const beat = ok(applyAction(played, away('p0', false), windowEnd - 1))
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

  test('an optional play in the turn that timed out ends the turn after the bot delay', () => {
    const state: GameState = {
      ...table([cards(SELF, 4), cards(SELF, 3), cards(SELF, 3)], 0),
      turn: { seat: 0, bonusPlays: 1 },
    }
    const first = advance(state, T0 + turnMs)
    expect(first.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    const second = advance(first, T0 + turnMs + windowMs)
    expect(second.turn).toEqual({ seat: 0, bonusPlays: 0 })
    expect(second.phase).toEqual({
      kind: 'play',
      deadline: T0 + turnMs + windowMs + botDelayMs,
      optional: true,
    })
    const done = advance(second, T0 + turnMs + windowMs + botDelayMs)
    expect(done.log.filter((e) => e.type === 'play' && e.seat === 'p0')).toHaveLength(1)
    expect(done.log).toContainEqual({
      at: T0 + turnMs + windowMs + botDelayMs,
      type: 'pass',
      seat: 'p0',
      auto: true,
    })
    expect(done.turn.seat).toBe(1)
    expect(done.seats[0].away).toBe(true)
  })

  test('an automatic player card picks a legal target', () => {
    const state = table([cards(PLAYER, 2), cards(SELF, 2), []], 0)
    const after = advance(state, T0 + turnMs)
    expect(after.log[0]).toMatchObject({ type: 'play', seat: 'p0', target: 'p1', auto: true })
  })

  test('a late action is judged after the deadline settles', () => {
    const state = newGame(ids(3), SEED, T0, { [SELF]: 40 })
    const seat = state.seats[state.turn.seat]
    const late = play(seat.id, seat.hand[0].id)
    expect(errorOf(applyAction(state, late, T0 + firstTurnMs))).toBe('wrong-phase')
    expect(errorOf(applyAction(state, late, T0 + firstTurnMs + windowMs))).toBe('not-your-turn')
  })
})

function defOf<T extends Effect['type']>(
  type: T,
): { kind: string; effect: Extract<Effect, { type: T }> } {
  const def = CARD_DEFS.find((d) => d.effect.type === type)!
  return { kind: def.kind, effect: def.effect as Extract<Effect, { type: T }> }
}

const PICKPOCKET = defOf('take-chosen')
const BURGLE = defOf('take-random')
const CITY_TAX = defOf('collect')
const BURN = defOf('discard-random')
const SCAVENGE = defOf('draw-discard')
const def = (kind: string) => CARD_DEFS.find((d) => d.kind === kind)!
const RUSH = CARD_DEFS.find((d) => d.mayPlay)!
const LOOT = defOf('loot')
const ROUGH = defOf('rough-up')
const EXPLODE = defOf('explode')
const PURIFY = CARD_DEFS.find((d) => d.effect.type === 'discard-random' && d.effect.floor)!
const RAISE = CARD_DEFS.find((d) => d.effect.type === 'draw-discard' && d.effect.dropHand)!
const SHIELD = defOf('shield')
const DECOY = defOf('cancel')
const { choiceMs, faceUpChoiceMs } = DEFAULT_GAME_CONFIG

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
  return [
    ...state.seats.flatMap((s) => [...s.hand, ...s.inFront]),
    ...state.discard,
    ...state.drawPile,
  ]
    .map((c) => c.id)
    .sort()
}

// Only the receiver's view names the moved cards.
function namesNoMovedCard(state: GameState, moved: string[], receiver = 'p0'): void {
  for (const seat of [null, ...state.seats.map((s) => s.id)]) {
    if (seat === receiver) continue
    const logged = JSON.stringify(viewFor(state, seat).log)
    for (const id of moved) expect(logged).not.toContain(`"${id}"`)
  }
}

describe('take-chosen', () => {
  test('opens a choice for the player to pick from the target, then moves the pick', () => {
    const [mine, theirs] = [cards(PICKPOCKET.kind, 2), cards(SELF, PICKPOCKET.effect.count + 2)]
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    const opened = settled(state, play('p0', mine[0].id, 'p1'), T0 + 5)
    expect(opened.phase).toEqual({
      kind: 'choice',
      played: { seat: 'p0', card: mine[0], target: 'p1' },
      strike: { player: 'p0', target: 'p1', turned: false },
      repeats: 0,
      choices: [
        { kind: 'cards', seat: 'p0', pickFrom: { seat: 'p1' }, count: PICKPOCKET.effect.count },
      ],
      deadline: T0 + 5 + faceUpChoiceMs,
    })
    expect(opened.turn.seat).toBe(0)

    const picked = theirs.slice(0, PICKPOCKET.effect.count).map((c) => c.id)
    const after = ok(applyAction(opened, choose('p0', picked), T0 + 9))
    expect(hand(after, 0)).toEqual([mine[1].id, ...picked])
    expect(hand(after, 1)).toEqual(theirs.slice(PICKPOCKET.effect.count).map((c) => c.id))
    expect(after.log).toContainEqual({
      at: T0 + 9,
      type: 'took',
      seat: 'p0',
      from: 'p1',
      count: picked.length,
      cards: theirs.slice(0, PICKPOCKET.effect.count),
    })
    expect(after.turn.seat).toBe(1)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 9 + turnMs })
    namesNoMovedCard(after, picked)
  })

  test('gives a minute to pick face up, where a face-down pick gets 15 seconds', () => {
    expect(faceUpChoiceMs).toBe(60_000)
    expect(choiceMs).toBe(15_000)
    for (const [kind, length] of [
      [PICKPOCKET.kind, faceUpChoiceMs],
      [BURGLE.kind, choiceMs],
    ] as const) {
      const mine = cards(kind, 2)
      const state = table([mine, cards(SELF, 4), cards(SELF, 2)], 0, [])
      const opened = unpicked(state, play('p0', mine[0].id, 'p1'), T0)
      expect(choiceOf(opened).deadline).toBe(T0 + length)
    }
  })

  test('when the minute runs out a random card is taken and nobody is marked away', () => {
    const mine = cards(PICKPOCKET.kind, 2)
    const theirs = cards(SELF, 6)
    const base = table([mine, theirs, cards(SELF, 2)], 0, [])
    const taken = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const state = { ...base, rng: newGame(ids(3), [i, 7, 7, 7], T0, DECK).rng }
        const opened = unpicked(state, play('p0', mine[0].id, 'p1'), T0)
        expect(advance(opened, T0 + faceUpChoiceMs - 1).phase.kind).toBe('choice')
        const after = advance(opened, T0 + faceUpChoiceMs)
        expect(after.phase).toEqual({ kind: 'play', deadline: T0 + faceUpChoiceMs + turnMs })
        expect(after.seats.map((s) => s.away)).toEqual([false, false, false])
        expect(hand(after, 1)).toHaveLength(theirs.length - PICKPOCKET.effect.count)
        return hand(after, 0).at(-1)
      }),
    )
    expect(taken.size).toBeGreaterThan(1)
  })

  test('a target holding count or fewer hands them all over with no choice', () => {
    const mine = cards(PICKPOCKET.kind, 2)
    const theirs = cards(SELF, PICKPOCKET.effect.count)
    const state = table([mine, theirs, cards(SELF, 2), cards(SELF, 2)], 0)
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(after.phase.kind).toBe('play')
    expect(hand(after, 0)).toEqual([mine[1].id, ...theirs.map((c) => c.id)])
    expect(after.finishOrder).toEqual([['p1']])
  })

  test('a target with no cards at resolution gives nothing and goes out', () => {
    const mine = cards(PICKPOCKET.kind, 2)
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
  const count = BURGLE.effect.count

  test.each([count + 2, count, Math.max(1, count - 1)])(
    'takes min(count, hand) random cards from a target holding %i',
    (held) => {
      const mine = cards(BURGLE.kind, 2)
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
        cards: expect.any(Array),
      })
      expect(after.seats[1].out).toBe(taken === held)
      expect(allCardIds(after)).toEqual(allCardIds(state))
      namesNoMovedCard(after, gained)
      expect(settled(state, play('p0', mine[0].id, 'p1'), T0)).toEqual(after)
    },
  )

  test('different seeds take different cards', () => {
    const mine = cards(BURGLE.kind, 2)
    const theirs = cards(SELF, 6)
    const base = table([mine, theirs, cards(SELF, 2)], 0)
    const taken = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const state = { ...base, rng: newGame(ids(3), [i, 5, 5, 5], T0, DECK).rng }
        return hand(timedOut(unpicked(state, play('p0', mine[0].id, 'p1'), T0)), 0).join()
      }),
    )
    expect(taken.size).toBeGreaterThan(1)
  })

  test('a target with no cards at resolution gives nothing', () => {
    const mine = cards(BURGLE.kind, 2)
    const state = patch(table([mine, [], cards(SELF, 2)], 0), { p1: { out: false } })
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.log.some((e) => e.type === 'took')).toBe(false)
    expect(after.finishOrder).toEqual([['p1']])
  })
})

describe('collect', () => {
  const each = CITY_TAX.effect.each

  test('every other seat that is in, unshielded and holding a card gives, all at once', () => {
    const mine = cards(CITY_TAX.kind, 1)
    const state = patch(
      table([mine, cards(SELF, each + 2), cards(SELF, 3), [], cards(SELF, 1)], 0),
      { p2: { shielded: true } },
    )
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(choiceOf(opened).choices).toEqual([
      { kind: 'cards', seat: 'p1', pickFrom: 'own-hand', count: each },
    ])
    const fromP4 = hand(state, 4)
    expect(hand(opened, 4)).toEqual([])

    const fromP1 = hand(opened, 1).slice(0, each)
    expect(errorOf(applyAction(opened, choose('p4', fromP4), T0 + 1))).toBe('not-your-choice')
    const after = ok(applyAction(opened, choose('p1', fromP1), T0 + 2))
    expect(hand(after, 0)).toEqual([...fromP4, ...fromP1])
    expect(after.seats[0].out).toBe(false)
    expect(hand(after, 2)).toEqual(hand(state, 2))
    expect(after.log.filter((e) => e.type === 'took')).toEqual([
      {
        at: T0,
        type: 'took',
        seat: 'p0',
        from: 'p4',
        count: fromP4.length,
        cards: state.seats[4].hand,
      },
      { at: T0 + 2, type: 'took', seat: 'p0', from: 'p1', count: each, cards: expect.any(Array) },
    ])
    expect(after.finishOrder).toEqual([['p4']])
    namesNoMovedCard(after, [...fromP1, ...fromP4])
  })

  test('a shielded player still collects', () => {
    const mine = cards(CITY_TAX.kind, 2)
    const state = patch(table([mine, cards(SELF, 3), cards(SELF, 3)], 0), {
      p0: { shielded: true },
    })
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(choiceOf(opened).choices.map((c) => c.seat)).toEqual(['p1', 'p2'])
  })

  test('with every other seat shielded nobody chooses and the turn moves on at once', () => {
    const mine = cards(CITY_TAX.kind, 2)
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
    const mine = cards(CITY_TAX.kind, 1)
    const state = table([mine, cards(SELF, 1), cards(SELF, 1), cards(SELF, 3)], 0)
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(choiceOf(opened).choices.map((c) => c.seat)).toEqual(['p3'])
    const s = ok(applyAction(opened, choose('p3', hand(opened, 3).slice(0, each)), T0))
    expect(s.finishOrder).toEqual([['p1', 'p2']])
    expect(s.phase.kind).toBe('play')
  })
})

describe('discard-random', () => {
  const count = BURN.effect.count

  test.each([count + 2, count, 1])('Burn discards min(count, hand) random cards of %i', (held) => {
    const mine = cards(BURN.kind, 2)
    const theirs = cards(SELF, held)
    const state = table([mine, theirs, cards(SELF, 2), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    const burned = after.discard.slice(1)
    expect(burned).toHaveLength(Math.min(count, held))
    expect([...burned.map((c) => c.id), ...hand(after, 1)].sort()).toEqual(
      theirs.map((c) => c.id).sort(),
    )
    expect(after.log).toContainEqual({ at: T0, type: 'burned', seat: 'p1', cards: burned })
    expect(after.finishOrder).toEqual(held <= count ? [['p1']] : [])
    expect(after.phase.kind).toBe('play')
  })

  test('different seeds burn different cards', () => {
    const mine = cards(BURN.kind, 2)
    const base = table([mine, cards(SELF, 7), cards(SELF, 2)], 0, [])
    const burned = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const state = { ...base, rng: newGame(ids(3), [i, 5, 5, 5], T0, DECK).rng }
        return hand(timedOut(unpicked(state, play('p0', mine[0].id, 'p1'), T0)), 1).join()
      }),
    )
    expect(burned.size).toBeGreaterThan(1)
  })

  test.each([
    [9, 4],
    [7, 4],
    [5, 2],
    [4, 1],
    [3, 0],
    [1, 0],
  ])('Purify on %i cards discards %i, never going below 3', (held, gone) => {
    const mine = cards(PURIFY.kind, 2)
    const state = table([mine, cards(SELF, held), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(hand(after, 1)).toHaveLength(held - gone)
    expect(after.discard).toHaveLength(1 + gone)
    expect(after.log.some((e) => e.type === 'burned')).toBe(gone > 0)
  })

  test('burning both last hands at turn end is a tie', () => {
    const mine = cards(BURN.kind, 1)
    const state = table([mine, [], cards(SELF, Math.min(2, count))], 0, [])
    const after = settled({ ...state, finishOrder: [['p1']] }, play('p0', mine[0].id, 'p2'), T0)
    expect(after.phase).toEqual({ kind: 'over', winners: ['p0', 'p2'], tie: true })
    expect(after.finishOrder).toEqual([['p1'], ['p0', 'p2']])
  })
})

describe('rough-up', () => {
  const { discard, steal } = ROUGH.effect

  test('discards, then steals while the target still holds more than the player', () => {
    const mine = cards(ROUGH.kind, 4)
    const theirs = cards(SELF, discard + 5)
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(hand(after, 1)).toHaveLength(5 - steal)
    expect(hand(after, 0)).toHaveLength(3 + steal)
    expect(after.discard).toHaveLength(1 + discard)
    const types = after.log.filter((e) => e.type === 'burned' || e.type === 'took')
    expect(types.map((e) => e.type)).toEqual(['burned', 'took'])
    namesNoMovedCard(after, hand(after, 0).slice(3))
  })

  test.each([3, 2])(
    'steals nothing when the target is left with %i, no more than the player',
    (left) => {
      const mine = cards(ROUGH.kind, 4)
      const state = table([mine, cards(SELF, discard + left), cards(SELF, 2)], 0, [])
      const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
      expect(hand(after, 1)).toHaveLength(left)
      expect(hand(after, 0)).toHaveLength(3)
      expect(after.log.some((e) => e.type === 'took')).toBe(false)
    },
  )

  test('a target with fewer than it discards loses them all and gives nothing', () => {
    const mine = cards(ROUGH.kind, 2)
    const state = table([mine, cards(SELF, 1), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(hand(after, 1)).toEqual([])
    expect(after.finishOrder).toEqual([['p1']])
  })
})

describe('explode', () => {
  test('takes one random card from every other unshielded seat, and nothing from a shield', () => {
    const mine = cards(EXPLODE.kind, 2)
    const state = patch(table([mine, cards(SELF, 3), cards(SELF, 3), cards(SELF, 3)], 0, []), {
      p3: { shielded: true },
    })
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.seats.map((s) => s.hand.length)).toEqual([1, 2, 2, 3])
    expect(
      after.log.filter((e) => e.type === 'burned').map((e) => e.type === 'burned' && e.seat),
    ).toEqual(['p1', 'p2'])
  })

  test('repeats while a round brings someone new to 0, then stops', () => {
    const mine = cards(EXPLODE.kind, 2)
    const state = table([mine, cards(SELF, 1), cards(SELF, 4), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id), T0)
    // Round 1 empties p1, round 2 empties p3, round 3 leaves p2 with 1 and empties nobody.
    expect(after.seats.map((s) => s.hand.length)).toEqual([1, 0, 1, 0])
    expect(after.log.filter((e) => e.type === 'burned')).toHaveLength(3 + 2 + 1)
    expect(after.finishOrder).toEqual([['p1', 'p3']])
    expect(after.turn.seat).toBe(2)
  })

  test('a seat already at 0 does not count as newly emptied', () => {
    const mine = cards(EXPLODE.kind, 2)
    const state = patch(table([mine, [], cards(SELF, 3), cards(SELF, 3)], 0, []), {
      p1: { out: false },
    })
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.seats.map((s) => s.hand.length)).toEqual([1, 0, 2, 2])
  })

  test('emptying everyone else wins the game at turn end', () => {
    const mine = cards(EXPLODE.kind, 2)
    const state = table([mine, cards(SELF, 1), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.phase).toEqual({ kind: 'over', winners: ['p0'], tie: false })
    expect(after.finishOrder).toEqual([['p1', 'p2']])
  })
})

describe('draw-discard', () => {
  test('Scavenge draws at random from the discard pile, itself included', () => {
    const mine = cards(SCAVENGE.kind, 2)
    const pile = cards(SELF, 5)
    const state = { ...table([mine, cards(SELF, 2), cards(SELF, 2)], 0, []), discard: pile }
    const after = settled(state, play('p0', mine[0].id), T0)
    const drawn = hand(after, 0).slice(1)
    expect(drawn).toHaveLength(SCAVENGE.effect.count)
    expect([...drawn, ...after.discard.map((c) => c.id)].sort()).toEqual(
      [...pile, mine[0]].map((c) => c.id).sort(),
    )
    expect(after.log).toContainEqual({
      at: T0,
      type: 'drew',
      seat: 'p0',
      count: SCAVENGE.effect.count,
      cards: drawn.map((id) => [...pile, mine[0]].find((c) => c.id === id)),
    })
    namesNoMovedCard(
      after,
      drawn.filter((id) => id !== mine[0].id),
    )
  })

  test('the cards Scavenge leaves on the discard pile keep their order', () => {
    const mine = cards(SCAVENGE.kind, 2)
    const pile = cards(SELF, 8)
    const state = { ...table([mine, cards(SELF, 2), cards(SELF, 2)], 0, []), discard: pile }
    const after = settled(state, play('p0', mine[0].id), T0)
    const drawn = new Set(hand(after, 0).slice(1))
    expect(after.discard).toEqual([...pile, mine[0]].filter((c) => !drawn.has(c.id)))
  })

  test('with fewer cards in the discard pile, it takes what is there', () => {
    const mine = cards(SCAVENGE.kind, 1)
    const state = table([mine, cards(SELF, 2), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(hand(after, 0)).toEqual([mine[0].id])
    expect(after.discard).toEqual([])
    expect(after.log).toContainEqual({ at: T0, type: 'drew', seat: 'p0', count: 1, cards: mine })
  })

  test('Raise Dead discards the whole hand face up, then draws 6', () => {
    const mine = [...cards(RAISE.kind, 1), ...cards(SELF, 3)]
    const pile = cards(PLAYER, 10)
    const state = { ...table([mine, cards(SELF, 2), cards(SELF, 2)], 0, []), discard: pile }
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.log).toContainEqual({ at: T0, type: 'burned', seat: 'p0', cards: mine.slice(1) })
    expect(hand(after, 0)).toHaveLength(6)
    expect(after.discard).toHaveLength(10 + 4 - 6)
    expect(allCardIds(after)).toEqual(allCardIds(state))
  })

  test('Raise Dead lays the hand down in id order, not in the order its cards arrived', () => {
    const mine = [...cards(RAISE.kind, 1), ...cards(SELF, 3).reverse()]
    const pile = cards(PLAYER, 10)
    const state = { ...table([mine, cards(SELF, 2), cards(SELF, 2)], 0, []), discard: pile }
    const after = settled(state, play('p0', mine[0].id), T0)
    const burned = after.log.find((e) => e.type === 'burned' && e.seat === 'p0')
    expect(burned).toMatchObject({ cards: mine.slice(1).reverse() })
  })

  test('Raise Dead with a small discard pile draws everything there', () => {
    const mine = [...cards(RAISE.kind, 1), ...cards(SELF, 1)]
    const state = table([mine, cards(SELF, 2), cards(SELF, 2)], 0, [])
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(hand(after, 0).sort()).toEqual(mine.map((c) => c.id).sort())
    expect(after.discard).toEqual([])
  })
})

describe('shield and cancel', () => {
  test('a shield blocks being targeted until the next turn starts', () => {
    const state = table(
      [cards(SHIELD.kind, 3), cards(PICKPOCKET.kind, 3), cards(SHIELD.kind, 3)],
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

  test('a Giant Shield lies in front of its player, out of the discard pile, until their next turn', () => {
    const mine = cards(SHIELD.kind, 3)
    const state = table([mine, cards(SELF, 3), cards(SELF, 3)], 0)
    const opened = ok(applyAction(state, play('p0', mine[0].id), T0))
    expect(opened.discard).toEqual([mine[0]])
    let s = advance(opened, T0 + windowMs)
    expect(s.seats[0].inFront).toEqual([mine[0]])
    expect(s.discard).toEqual([])
    for (const seat of [null, 'p0', 'p1']) {
      expect(viewFor(s, seat).seats[0].inFront).toEqual([mine[0]])
      expect(viewFor(s, seat).discard).toEqual([])
    }
    s = settled(s, play('p1', hand(s, 1)[0]), T0 + 2 * windowMs)
    expect(s.seats[0].inFront).toEqual([mine[0]])
    s = settled(s, play('p2', hand(s, 2)[0]), T0 + 3 * windowMs)
    expect(s.turn.seat).toBe(0)
    expect(s.seats[0]).toMatchObject({ shielded: false, inFront: [] })
    expect(s.discard.at(-1)).toEqual(mine[0])
  })

  test('Scavenge never draws a Giant Shield lying in front of a player', () => {
    const shield = cards(SHIELD.kind, 1)
    const mine = [...cards(SCAVENGE.kind, 1), ...cards(SELF, 1)]
    const state = patch(table([mine, cards(SELF, 2), cards(SELF, 2)], 0, []), {
      p2: { shielded: true, inFront: shield },
    })
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.log.filter((e) => e.type === 'drew')).toHaveLength(1)
    expect(after.seats[2].inFront).toEqual(shield)
    expect(after.seats[0].hand.map((c) => c.id)).not.toContain(shield[0].id)
  })

  test('a Giant Shield goes to the discard pile when its turn is skipped, or its player goes out', () => {
    const shield = cards(SHIELD.kind, 1)
    const skipped = patch(table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0, []), {
      p1: { shielded: true, inFront: shield, skipNext: true },
    })
    const afterSkip = settled(skipped, play('p0', hand(skipped, 0)[0]), T0)
    expect(afterSkip.turn.seat).toBe(2)
    expect(afterSkip.seats[1]).toMatchObject({ shielded: false, inFront: [] })
    expect(afterSkip.discard).toContainEqual(shield[0])

    const last = cards(SHIELD.kind, 1)
    const out = table([last, cards(SELF, 2), cards(SELF, 2)], 0, [])
    const afterOut = settled(out, play('p0', last[0].id), T0)
    expect(afterOut.seats[0]).toMatchObject({ out: true, shielded: false, inFront: [] })
    expect(afterOut.discard).toEqual(last)
  })

  test('a shield keeps City Tax and Corpse Explosion off its player', () => {
    for (const kind of [CITY_TAX.kind, EXPLODE.kind]) {
      const mine = cards(kind, 2)
      const state = patch(table([mine, cards(SELF, 3), cards(SELF, 3)], 0, []), {
        p1: { shielded: true },
        p2: { shielded: true },
      })
      const after = settled(state, play('p0', mine[0].id), T0)
      expect(hand(after, 1)).toEqual(hand(state, 1))
      expect(hand(after, 2)).toEqual(hand(state, 2))
      expect(after.phase.kind).toBe('play')
    }
  })

  test('a cancel card played as the turn card does nothing', () => {
    const mine = cards(DECOY.kind, 2)
    const state = table([mine, cards(SELF, 2), cards(SELF, 2)], 0)
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.seats.map((s) => ({ ...s, hand: [] }))).toEqual(
      state.seats.map((s) => ({ ...s, hand: [] })),
    )
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.discard).toEqual([mine[0]])
  })
})

describe('optional plays', () => {
  const endTurn = (seat: string) => ({ type: 'endTurn' as const, seat })

  function rushed(extra: Card[] = cards(SELF, 2)) {
    const mine = [...cards(RUSH.kind, 1), ...extra]
    const theirs = cards(SELF, 3)
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    return { mine, state, after: settled(state, play('p0', mine[0].id, 'p1'), T0) }
  }

  test('Adrenaline Rush steals one random card, then offers an optional play', () => {
    const { mine, after } = rushed()
    expect(hand(after, 0)).toHaveLength(mine.length - 1 + 1)
    expect(hand(after, 1)).toHaveLength(2)
    expect(after.turn).toEqual({ seat: 0, bonusPlays: 0 })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + turnMs, optional: true })
  })

  test('the optional play can be used, and then the turn ends', () => {
    const { mine, after } = rushed(cards(SHIELD.kind, 2))
    const next = settled(after, play('p0', mine[1].id), T0 + 100)
    expect(next.turn.seat).toBe(1)
    expect(next.seats[0].shielded).toBe(true)
  })

  test('End turn passes without playing, and only on an optional play', () => {
    const { state, after } = rushed()
    expect(errorOf(applyAction(state, endTurn('p0'), T0))).toBe('must-play')
    expect(errorOf(applyAction(after, endTurn('p1'), T0 + 1))).toBe('not-your-turn')
    expect(errorOf(applyAction(after, endTurn('nobody'), T0 + 1))).toBe('unknown-seat')
    const ended = ok(applyAction(after, endTurn('p0'), T0 + 10))
    expect(ended.log.at(-2)).toEqual({ at: T0 + 10, type: 'pass', seat: 'p0' })
    expect(ended.turn.seat).toBe(1)
    expect(hand(ended, 0)).toEqual(hand(after, 0))
    const windowed = ok(applyAction(after, play('p0', hand(after, 0)[0]), T0 + 10))
    expect(errorOf(applyAction(windowed, endTurn('p0'), T0 + 11))).toBe('wrong-phase')
  })

  test('when the optional play times out the turn just ends, and nobody is marked away', () => {
    const { after } = rushed()
    const timed = advance(after, T0 + turnMs)
    expect(timed.log.filter((e) => e.type === 'play')).toHaveLength(1)
    expect(timed.log).toContainEqual({ at: T0 + turnMs, type: 'pass', seat: 'p0', auto: true })
    expect(timed.seats[0].away).toBe(false)
    expect(timed.turn.seat).toBe(1)
    expect(timed.phase).toEqual({ kind: 'play', deadline: T0 + 2 * turnMs })
  })

  test('an away seat ends its optional play after the bot delay instead of playing', () => {
    const { after } = rushed()
    const marked = ok(applyAction(after, away('p0'), T0 + 5))
    expect(marked.phase).toEqual({ kind: 'play', deadline: T0 + 5 + botDelayMs, optional: true })
    const timed = advance(marked, T0 + 5 + botDelayMs)
    expect(timed.log.filter((e) => e.type === 'play')).toHaveLength(1)
    expect(timed.turn.seat).toBe(1)
  })

  test('a Rush played when time ran out leads to an optional play on the bot delay', () => {
    const mine = cards(RUSH.kind, 3)
    const state = table([mine, cards(SELF, 3), cards(SELF, 2)], 0, [])
    // The steal is a face-down pick, made after the bot delay for the away seat.
    const picking = advance(state, T0 + turnMs + windowMs)
    expect(picking.phase).toMatchObject({
      kind: 'choice',
      deadline: T0 + turnMs + windowMs + botDelayMs,
    })
    const auto = advance(picking, T0 + turnMs + windowMs + botDelayMs)
    expect(auto.phase).toEqual({
      kind: 'play',
      deadline: T0 + turnMs + windowMs + 2 * botDelayMs,
      optional: true,
    })
    const passed = advance(auto, T0 + turnMs + windowMs + 2 * botDelayMs)
    expect(passed.log.filter((e) => e.type === 'play')).toHaveLength(1)
    expect(passed.turn.seat).toBe(1)
  })

  test('a Rush in the optional play offers another; a cancelled Rush offers none', () => {
    const { after } = rushed(cards(RUSH.kind, 2))
    const again = settled(after, play('p0', hand(after, 0)[0], 'p1'), T0 + 100)
    expect(again.phase).toMatchObject({ kind: 'play', optional: true })

    const mine = cards(RUSH.kind, 2)
    const state = table([mine, [...cards(DECOY.kind), ...cards(SELF, 2)], cards(SELF, 2)], 0)
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, { type: 'alibi', seat: 'p1', cardId: hand(s, 1)[0] }, T0))
    s = advance(s, T0 + windowMs)
    expect(s.turn.seat).toBe(1)
  })

  test('a Rush with nobody to target still offers the optional play', () => {
    const mine = cards(RUSH.kind, 2)
    const state = patch(table([mine, cards(SELF, 2), cards(SELF, 2)], 0), {
      p1: { shielded: true },
      p2: { shielded: true },
    })
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.phase).toMatchObject({ kind: 'play', optional: true })
    expect(hand(after, 0)).toEqual([mine[1].id])
  })

  test('a Rush that leaves its player with no cards ends the turn', () => {
    const mine = cards(RUSH.kind, 1)
    const state = patch(table([mine, cards(SELF, 2), cards(SELF, 2)], 0), {
      p1: { shielded: true },
      p2: { shielded: true },
    })
    const after = settled(state, play('p0', mine[0].id), T0)
    expect(after.finishOrder).toEqual([['p0']])
    expect(after.turn.seat).toBe(1)
  })
})

describe('loot', () => {
  const pick = (seat: string, rarity: Rarity): PickRarityAction => ({
    type: 'pickRarity',
    seat,
    rarity,
  })
  const COMMON = CARD_DEFS.find((d) => d.rarity === 'common')!.kind
  const RARE = CARD_DEFS.find((d) => d.rarity === 'rare')!.kind

  function looting(theirs: Card[]) {
    const mine = cards(LOOT.kind, 2)
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    return { mine, opened: settled(state, play('p0', mine[0].id, 'p1'), T0) }
  }

  test('opens a rarity choice for the player', () => {
    const { mine, opened } = looting(cards(COMMON, 3))
    expect(opened.phase).toEqual({
      kind: 'choice',
      played: { seat: 'p0', card: mine[0], target: 'p1' },
      strike: { player: 'p0', target: 'p1', turned: false },
      repeats: 0,
      choices: [{ kind: 'rarity', seat: 'p0' }],
      step: { kind: 'pull' },
      deadline: T0 + choiceMs,
    })
  })

  test('each match asks for a rarity again, then a new face-down pull', () => {
    const theirs = cards(COMMON, 3)
    const { opened } = looting(theirs)
    let s = ok(applyAction(opened, pick('p0', 'common'), T0 + 3))
    expect(s.phase).toMatchObject({
      kind: 'choice',
      choices: [{ kind: 'blind', seat: 'p0', from: 'p1', count: 1 }],
      step: { kind: 'match', rarity: 'common' },
      deadline: T0 + 3 + choiceMs,
    })
    s = ok(applyAction(s, spots('p0', [[2]]), T0 + 5))
    expect(hand(s, 0).at(-1)).toBe(theirs[2].id)
    expect(s.phase).toMatchObject({
      kind: 'choice',
      choices: [{ kind: 'rarity', seat: 'p0' }],
      step: { kind: 'pull', again: true },
      deadline: T0 + 5 + choiceMs,
    })
    s = ok(applyAction(s, pick('p0', 'common'), T0 + 6))
    s = ok(applyAction(s, spots('p0', [[0]]), T0 + 7))
    // The last card is taken without a pick, so the loop ends with the hand.
    s = ok(applyAction(s, pick('p0', 'common'), T0 + 8))
    expect(hand(s, 1)).toEqual([])
    expect(s.log.filter((e) => e.type === 'took')).toEqual([
      { at: T0 + 5, type: 'took', seat: 'p0', from: 'p1', count: 1, cards: [theirs[2]] },
      { at: T0 + 7, type: 'took', seat: 'p0', from: 'p1', count: 1, cards: [theirs[0]] },
      { at: T0 + 8, type: 'took', seat: 'p0', from: 'p1', count: 1, cards: [theirs[1]] },
    ])
    namesNoMovedCard(
      s,
      theirs.map((c) => c.id),
    )
    expect(s.finishOrder).toEqual([['p1']])
  })

  test('stops after the first card that does not match', () => {
    const { opened } = looting(cards(COMMON, 4))
    const picked = ok(applyAction(opened, pick('p0', 'legendary'), T0 + 3))
    const after = ok(applyAction(picked, spots('p0', [[1]]), T0 + 4))
    expect(hand(after, 1)).toHaveLength(3)
    expect(after.log.filter((e) => e.type === 'took')).toMatchObject([{ count: 1 }])
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 4 + turnMs })
  })

  test('with mixed rarities and its timers left to run, it stops on the first miss', () => {
    for (let seed = 0; seed < 10; seed++) {
      const theirs = [...cards(COMMON, 3), ...cards(RARE, 3)]
      const { opened } = looting(theirs)
      let s: GameState = { ...opened, rng: newGame(ids(3), [seed, 2, 2, 2], T0, DECK).rng }
      s = ok(applyAction(s, pick('p0', 'rare'), T0 + 3))
      while (s.phase.kind === 'choice') {
        const open = choiceOf(s).choices[0]
        s =
          open.kind === 'rarity'
            ? ok(applyAction(s, pick('p0', 'rare'), s.phase.deadline - 1))
            : advance(s, s.phase.deadline)
      }
      const stolen = s.log.flatMap((e) => (e.type === 'took' ? e.cards! : []))
      expect(stolen.slice(0, -1).every((c) => def(c.kind).rarity === 'rare')).toBe(true)
      const last = stolen.at(-1)!
      expect(def(last.kind).rarity !== 'rare' || hand(s, 1).length === 0).toBe(true)
    }
  })

  test('validates the pick', () => {
    const { opened } = looting(cards(COMMON, 3))
    expect(errorOf(applyAction(opened, pick('p1', 'rare'), T0))).toBe('not-your-choice')
    expect(errorOf(applyAction(opened, pick('nobody', 'rare'), T0))).toBe('unknown-seat')
    const bad = { type: 'pickRarity', seat: 'p0', rarity: 'epic' } as unknown as PickRarityAction
    expect(errorOf(applyAction(opened, bad, T0))).toBe('bad-rarity')
    expect(errorOf(applyAction(opened, choose('p0', [hand(opened, 1)[0]]), T0))).toBe(
      'not-your-choice',
    )
    const plain = table([cards(SELF, 2), cards(SELF, 2), cards(SELF, 2)], 0)
    expect(errorOf(applyAction(plain, pick('p0', 'rare'), T0))).toBe('wrong-phase')
  })

  test('a rarity is picked at random when time runs out, or at once for an away player', () => {
    const { opened } = looting(cards(COMMON, 3))
    const timed = advance(opened, T0 + choiceMs)
    expect(timed.phase).toMatchObject({ kind: 'choice', step: { kind: 'match' } })
    const rarities = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const seeded = { ...opened, rng: newGame(ids(3), [i, 3, 3, 3], T0, DECK).rng }
        const after = choiceOf(advance(seeded, T0 + choiceMs))
        return after.step?.kind === 'match' ? after.step.rarity : undefined
      }),
    )
    expect(rarities.size).toBeGreaterThan(1)
    // Away, every rarity and pull is made after the bot delay.
    const marked = ok(applyAction(opened, away('p0'), T0 + 4))
    expect(marked.phase).toMatchObject({ kind: 'choice', deadline: T0 + 4 + botDelayMs })
    const pulled = advance(marked, T0 + 4 + botDelayMs)
    expect(pulled.log.find((e) => e.type === 'took')).toMatchObject({ at: T0 + 4 + botDelayMs })
  })

  test('a target with no cards opens no choice', () => {
    const mine = cards(LOOT.kind, 2)
    const state = patch(table([mine, [], cards(SELF, 2)], 0), { p1: { out: false } })
    const after = settled(state, play('p0', mine[0].id, 'p1'), T0)
    expect(after.phase.kind).toBe('play')
    expect(after.log.some((e) => e.type === 'took')).toBe(false)
  })
})

describe('choose', () => {
  const mine = cards(PICKPOCKET.kind, 2)
  const theirs = cards(SELF, 4)
  const opened = settled(table([mine, theirs, cards(SELF, 4)], 0), play('p0', mine[0].id, 'p1'), T0)
  const good = [theirs[1].id]

  test('refuses a seat with no open choice', () => {
    expect(errorOf(applyAction(opened, choose('p1', good), T0))).toBe('not-your-choice')
    expect(errorOf(applyAction(opened, choose('p2', good), T0))).toBe('not-your-choice')
    expect(errorOf(applyAction(opened, choose('nobody', good), T0))).toBe('unknown-seat')
  })

  test('refuses the wrong number of cards', () => {
    expect(errorOf(applyAction(opened, choose('p0', []), T0))).toBe('wrong-count')
    expect(errorOf(applyAction(opened, choose('p0', [...good, theirs[2].id]), T0))).toBe(
      'wrong-count',
    )
  })

  test('refuses duplicate ids', () => {
    const phase = choiceOf(opened)
    const two: GameState = {
      ...opened,
      phase: { ...phase, choices: [{ ...(phase.choices[0] as CardChoice), count: 2 }] },
    }
    expect(errorOf(applyAction(two, choose('p0', [good[0], good[0]]), T0))).toBe('duplicate-card')
  })

  test('refuses a card that is not in the hand it picks from', () => {
    expect(errorOf(applyAction(opened, choose('p0', [mine[1].id]), T0))).toBe('card-not-in-hand')
  })

  test('refuses outside a choice', () => {
    const state = table([mine, theirs, cards(SELF, 4)], 0)
    expect(errorOf(applyAction(state, choose('p0', good), T0))).toBe('wrong-phase')
    const over: GameState = { ...state, phase: { kind: 'over', winners: ['p0'], tie: false } }
    expect(errorOf(applyAction(over, choose('p0', good), T0))).toBe('game-over')
  })

  test('a play is refused during a choice', () => {
    expect(errorOf(applyAction(opened, play('p0', mine[1].id, 'p1'), T0))).toBe('wrong-phase')
  })

  test('never mutates its input', () => {
    const frozen = freezeDeep(structuredClone(opened))
    const snapshot = structuredClone(frozen)
    ok(applyAction(frozen, choose('p0', good), T0 + 1))
    advance(frozen, T0 + 10 * choiceMs)
    expect(frozen).toEqual(snapshot)
  })
})

describe('isCurrentGame', () => {
  test('accepts a game from these rules and refuses older or unknown ones', () => {
    const game = newGame(ids(3), SEED, T0, DECK)
    expect(isCurrentGame(game)).toBe(true)
    expect(isCurrentGame(null)).toBe(false)
    expect(isCurrentGame({})).toBe(false)
    const { rules: _, ...older } = game
    expect(isCurrentGame(older)).toBe(false)
    expect(isCurrentGame({ ...game, rules: game.rules - 1 })).toBe(false)
    const oldCards = patch(game, { p1: { hand: [{ id: 'c1', kind: 'rummage' }] } })
    expect(isCurrentGame(oldCards)).toBe(false)
    expect(isCurrentGame({ ...game, discard: [{ id: 'c2', kind: 'alibi' }] })).toBe(false)
  })
})

describe('choice deadlines', () => {
  function cityTaxTable(away: string[] = []): GameState {
    const mine = cards(CITY_TAX.kind, 2)
    const state = table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0)
    return settled(
      patch(state, Object.fromEntries(away.map((id) => [id, { away: true }]))),
      play('p0', mine[0].id),
      T0,
    )
  }

  test('a passed deadline fills every missing pick at random and chains the next deadline', () => {
    const opened = cityTaxTable()
    const answered = ok(applyAction(opened, choose('p2', hand(opened, 2).slice(0, 1)), T0 + 10))
    const deadline = T0 + ownChoiceMs
    expect(advance(answered, deadline - 1)).toBe(answered)
    const after = advance(answered, deadline)
    const took = after.log.filter((e) => e.type === 'took')
    expect(took.map((e) => e.at)).toEqual([deadline, deadline, deadline])
    expect(hand(after, 0)).toContain(hand(opened, 2)[0])
    expect(after.log.at(-1)).toEqual({ at: deadline, type: 'turn', seat: 'p1', drew: true })
    const later = advance(answered, deadline + 3 * turnMs + 5)
    expect(later.log.slice(0, after.log.length)).toEqual(after.log)
    expect(advance(answered, deadline + 3 * turnMs + 5)).toEqual(later)
  })

  test('a pick from your own hand that runs out marks its chooser away, like a missed turn', () => {
    const opened = cityTaxTable()
    const answered = ok(applyAction(opened, choose('p2', hand(opened, 2).slice(0, 1)), T0 + 10))
    const after = advance(answered, T0 + ownChoiceMs)
    expect(after.seats.map((s) => s.away)).toEqual([false, true, false, true])
    expect(after.turn.seat).toBe(1)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + ownChoiceMs + botDelayMs })
  })

  test('after a missed pick, later picks wait only the bot delay until the player is back', () => {
    const at = T0 + ownChoiceMs
    const missed = advance(cityTaxTable(['p2', 'p3']), at)
    expect(missed.seats.map((s) => s.away)).toEqual([false, true, true, true])
    const again: GameState = {
      ...missed,
      turn: { seat: 0, bonusPlays: 0 },
      phase: { kind: 'play', deadline: at + turnMs },
    }
    const tax = again.seats[0].hand.find((c) => c.kind === CITY_TAX.kind)!
    expect(settled(again, play('p0', tax.id), at + windowMs).phase).toMatchObject({
      kind: 'choice',
      deadline: at + windowMs + botDelayMs,
    })
    const back = ok(applyAction(again, away('p1', false), at))
    expect(settled(back, play('p0', tax.id), at + windowMs).phase).toMatchObject({
      kind: 'choice',
      deadline: at + windowMs + ownChoiceMs,
    })
  })

  test('a pick from another hand, face up or down, or a rarity that runs out marks nobody away', () => {
    for (const kind of [PICKPOCKET.kind, LOOT.kind, BURGLE.kind]) {
      const mine = cards(kind, 2)
      const state = table([mine, cards(SELF, 4), cards(SELF, 4)], 0)
      const opened = unpicked(state, play('p0', mine[0].id, 'p1'), T0)
      const length = kind === PICKPOCKET.kind ? faceUpChoiceMs : choiceMs
      expect(opened.phase).toMatchObject({ kind: 'choice', deadline: T0 + length })
      // Looting Spree follows its rarity with a pull, and each match opens another pair of picks.
      let after = opened
      while (after.phase.kind === 'choice') after = advance(after, after.phase.deadline)
      expect(after.phase.kind).toBe('play')
      expect(after.seats.map((s) => s.away)).toEqual([false, false, false])
    }
  })

  test('random picks differ across seeds', () => {
    const opened = cityTaxTable()
    const results = new Set(
      Array.from({ length: 12 }, (_, i) => {
        const state = { ...opened, rng: newGame(ids(3), [i, 9, 9, 9], T0, DECK).rng }
        return hand(advance(state, T0 + ownChoiceMs), 0).join()
      }),
    )
    expect(results.size).toBeGreaterThan(1)
  })

  test('a pick from your own hand lasts 1 minute', () => {
    expect(ownChoiceMs).toBe(60_000)
    expect(cityTaxTable().phase).toMatchObject({ kind: 'choice', deadline: T0 + 60_000 })
  })

  test('a choice waiting only on away seats uses the bot delay', () => {
    expect(cityTaxTable(['p1', 'p2', 'p3']).phase).toMatchObject({ deadline: T0 + botDelayMs })
    expect(cityTaxTable(['p1', 'p2']).phase).toMatchObject({ deadline: T0 + ownChoiceMs })
  })

  test('once everyone here has answered, away picks are filled and the effect finishes', () => {
    const opened = cityTaxTable(['p1', 'p3'])
    const after = ok(applyAction(opened, choose('p2', hand(opened, 2).slice(0, 1)), T0 + 20))
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 20 + botDelayMs })
    expect(after.seats[0].hand).toHaveLength(1 + 3 * CITY_TAX.effect.each)
  })
})

describe('Decoy Trap windows', () => {
  function alibi(seat: string, cardId: string): AlibiAction {
    return { type: 'alibi', seat, cardId }
  }

  function windowOf(state: GameState): Extract<Phase, { kind: 'window' }> {
    if (state.phase.kind !== 'window') throw new Error(`Expected a window, got ${state.phase.kind}`)
    return state.phase
  }

  // p0 is to play a Burgle at p1; p1 and p2 each hold two Decoy Traps.
  function burgleTable() {
    const mine = cards(BURGLE.kind, 2)
    const theirs = [...cards(DECOY.kind, 2), ...cards(SELF, 3)]
    const third = [...cards(DECOY.kind, 2), ...cards(SELF, 2)]
    const state = table([mine, theirs, third], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    return { mine, theirs, third, state, opened }
  }

  test('every play opens a full window, even when nobody holds a Decoy Trap', () => {
    const mine = cards(PICKPOCKET.kind, 2)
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

  test('away seats never play a Decoy Trap', () => {
    const state = patch(table([cards(SELF, 2), cards(DECOY.kind, 2), cards(DECOY.kind, 2)], 0), {
      p1: { away: true },
      p2: { away: true },
    })
    const after = advance(state, T0 + 5 * turnMs)
    expect(after.log.some((e) => e.type === 'alibi' || e.type === 'cancelled')).toBe(false)
  })

  describe('validation', () => {
    const { theirs, third, state, opened } = burgleTable()

    test('only during a window', () => {
      expect(errorOf(applyAction(state, alibi('p1', theirs[0].id), T0))).toBe('wrong-phase')
      const tax = cards(CITY_TAX.kind, 1)
      const victim = [...cards(DECOY.kind), ...cards(SELF, 5)]
      const choosing = settled(table([tax, victim, cards(SELF, 2)]), play('p0', tax[0].id), T0)
      expect(choosing.phase.kind).toBe('choice')
      const held = choosing.seats[1].hand.find((c) => c.kind === DECOY.kind)!
      expect(errorOf(applyAction(choosing, alibi('p1', held.id), T0))).toBe('wrong-phase')
      const over: GameState = { ...opened, phase: { kind: 'over', winners: ['p0'], tie: false } }
      expect(errorOf(applyAction(over, alibi('p1', theirs[0].id), T0))).toBe('game-over')
    })

    test('the seat must exist and still be in', () => {
      expect(errorOf(applyAction(opened, alibi('nobody', theirs[0].id), T0))).toBe('unknown-seat')
      const out = patch(opened, { p1: { out: true } })
      expect(errorOf(applyAction(out, alibi('p1', theirs[0].id), T0))).toBe('seat-out')
    })

    test('the card must be a Decoy Trap in that hand', () => {
      expect(errorOf(applyAction(opened, alibi('p1', third[0].id), T0))).toBe('card-not-in-hand')
      expect(errorOf(applyAction(opened, alibi('p1', 'nope'), T0))).toBe('card-not-in-hand')
      expect(errorOf(applyAction(opened, alibi('p1', theirs.at(-1)!.id), T0))).toBe(
        'not-a-cancel-card',
      )
    })

    test('a Decoy Trap after the window closed is judged against the next phase', () => {
      expect(errorOf(applyAction(opened, alibi('p1', theirs[0].id), T0 + windowMs))).toBe(
        'wrong-phase',
      )
      expect(applyAction(opened, alibi('p1', theirs[0].id), T0 + windowMs - 1).ok).toBe(true)
    })
  })

  test('a Decoy Trap goes face up to the discard pile, is logged and resets the window', () => {
    const { mine, theirs, opened } = burgleTable()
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

  test('each Decoy Trap resets the deadline from its own time, and the window closes only then', () => {
    const { theirs, third, opened } = burgleTable()
    const one = ok(applyAction(opened, alibi('p1', theirs[0].id), T0 + 6_000))
    const two = ok(applyAction(one, alibi('p2', third[0].id), T0 + 6_000 + windowMs - 1))
    const deadline = T0 + 6_000 + 2 * windowMs - 1
    expect(windowOf(two).deadline).toBe(deadline)
    expect(advance(two, deadline - 1)).toBe(two)
    const closed = pickLeftmost(advance(two, deadline), deadline)
    expect(closed.log.find((e) => e.type === 'took')).toMatchObject({ at: deadline })
    expect(closed.phase).toEqual({ kind: 'play', deadline: deadline + turnMs })
  })

  test('one Decoy Trap cancels the card: no effect, it stays in the discard, the turn moves on', () => {
    const { mine, theirs, state, opened } = burgleTable()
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

  test('two Decoy Traps run the card, three cancel it', () => {
    const { theirs, third, opened } = burgleTable()
    let s = ok(applyAction(opened, alibi('p1', theirs[0].id), T0 + 1))
    s = ok(applyAction(s, alibi('p2', third[0].id), T0 + 2))
    const ran = pickLeftmost(advance(s, T0 + 2 + windowMs), T0 + 2 + windowMs)
    expect(ran.log.some((e) => e.type === 'took')).toBe(true)
    expect(ran.log.some((e) => e.type === 'cancelled')).toBe(false)
    expect(hand(ran, 0)).toHaveLength(1 + BURGLE.effect.count)

    s = ok(applyAction(s, alibi('p1', theirs[1].id), T0 + 3))
    expect(windowOf(s).alibis.map((a) => a.seat)).toEqual(['p1', 'p2', 'p1'])
    const cancelled = advance(s, T0 + 3 + windowMs)
    expect(cancelled.log.some((e) => e.type === 'took')).toBe(false)
    expect(cancelled.log.filter((e) => e.type === 'cancelled')).toHaveLength(1)
    expect(cancelled.discard).toHaveLength(4)
  })

  test('the player can cancel their own card: a cancelled Giant Shield gives no shield', () => {
    const mine = [...cards(SHIELD.kind, 1), ...cards(DECOY.kind, 1), ...cards(SELF, 1)]
    const state = table([mine, cards(PICKPOCKET.kind, 2), cards(SELF, 2)], 0)
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p0', mine[1].id), T0 + 1))
    const after = advance(s, T0 + 1 + windowMs)
    expect(after.seats[0].shielded).toBe(false)
    expect(legalTargets(after, 'p1')).toContain('p0')
    expect(hand(after, 0)).toEqual([mine[2].id])
  })

  test('a cancelled card that would open a choice opens none', () => {
    const mine = cards(PICKPOCKET.kind, 2)
    const theirs = cards(SELF, PICKPOCKET.effect.count + 3)
    const state = table([mine, theirs, [...cards(DECOY.kind), ...cards(SELF, 2)]], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, alibi('p2', hand(s, 2)[0]), T0))
    const after = advance(s, T0 + windowMs)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + windowMs + turnMs })
    expect(hand(after, 1)).toEqual(theirs.map((c) => c.id))
  })

  test('a target that plays its last card as a Decoy Trap gives nothing and goes out', () => {
    const mine = [...cards(BURGLE.kind, 1), ...cards(DECOY.kind, 1), ...cards(SELF, 1)]
    const state = table([mine, cards(DECOY.kind, 1), cards(SELF, 2)], 0)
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

  test('a Decoy Trap that empties a hand out of turn puts that seat out after resolution', () => {
    const mine = cards(SELF, 2)
    const state = table([mine, cards(DECOY.kind, 1), cards(SELF, 2), cards(SELF, 2)], 0)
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
    const state = table([mine, cards(DECOY.kind, 1), []], 0)
    let s = ok(applyAction({ ...state, finishOrder: [['p2']] }, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p1', hand(s, 1)[0]), T0 + 1))
    const after = advance(s, T0 + 1 + windowMs)
    expect(after.phase).toEqual({ kind: 'over', winners: ['p0', 'p1'], tie: true })
    expect(after.finishOrder).toEqual([['p2'], ['p0', 'p1']])
  })

  test('deadlines chain from each passed deadline across a window and then a choice', () => {
    const mine = cards(PICKPOCKET.kind, 2)
    const theirs = cards(SELF, PICKPOCKET.effect.count + 2)
    const state = table([mine, theirs, cards(SELF, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    const closes = T0 + windowMs
    const picks = closes + faceUpChoiceMs
    expect(choiceOf(advance(opened, closes)).deadline).toBe(picks)
    const after = advance(opened, picks + turnMs)
    expect(after.log.find((e) => e.type === 'took')).toMatchObject({ at: picks, seat: 'p0' })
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
    const { theirs, opened } = burgleTable()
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
  const def = CARD_DEFS.find((d) => d.kind === card.kind)!
  const target = def.targeting === 'player' ? targets[0] : undefined
  const action = play(seat.id, card.id, target)
  return def.secondTarget && target !== undefined
    ? { ...action, secondTarget: targets.at(-1) }
    : action
}

function firstChoice(state: GameState): ChooseAction | PickRarityAction {
  const choice = choiceOf(state).choices.find((c) => !c.picked)!
  if (choice.kind === 'rarity') return { type: 'pickRarity', seat: choice.seat, rarity: 'common' }
  if (choice.kind === 'blind') {
    const mine = blindChoices(state).filter((c) => c.seat === choice.seat)
    // The rightmost places, so whole games take other cards than pickLeftmost does.
    const spots = mine.map((c) => {
      const size = state.seats.find((s) => s.id === c.from)!.hand.length
      return Array.from({ length: c.count }, (_, i) => size - 1 - i)
    })
    return { type: 'choose', seat: choice.seat, spots }
  }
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

// Windows take 0, 1 or 2 Decoy Traps in turn, so whole games see cards both cancelled and run.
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
  const dealt = Math.min(DECK_TOTAL, players * 7 + 12)
  expect(allCardIds(end)).toHaveLength(dealt)
  expect(new Set(allCardIds(end)).size).toBe(dealt)
}

describe('whole games', () => {
  test('the set-aside cards never come into play, and the next game deals from the whole deck', () => {
    const first = newGame(ids(2), SEED, T0, DECK)
    const dealt = new Set(allCardIds(first))
    expect(dealt.size).toBe(2 * 7 + 12)
    const end = playOut(first, (s, i) => act(s, T0 + i * 1000))
    expectFinished(end, 2)
    for (const id of allCardIds(end)) expect(dealt.has(id)).toBe(true)
    const seen = end.log.flatMap((e) =>
      'card' in e ? [e.card] : 'cards' in e ? (e.cards ?? []) : [],
    )
    for (const card of seen) expect(dealt.has(card.id)).toBe(true)
    const next = newGame(ids(2), [9, 9, 9, 9], T0, DECK)
    expect(allCardIds(next)).toHaveLength(2 * 7 + 12)
    expect(allCardIds(next).some((id) => !dealt.has(id))).toBe(true)
  })

  test('input state is never mutated', () => {
    const state = freezeDeep(newGame(ids(5), SEED, T0, DECK))
    const snapshot = JSON.parse(JSON.stringify(state))
    ok(applyAction(state, firstLegalPlay(state), T0 + 1))
    advance(state, T0 + 20 * turnMs)
    expect(state).toEqual(snapshot)
  })

  test('the same seed and actions give the same state', () => {
    const run = () =>
      playOut(newGame(ids(5), [9, 8, 7, 6], T0, DECK), (s, i) =>
        i % 3 === 2 ? advance(s, deadlineOf(s)) : act(s, T0 + i),
      )
    const a = run()
    expect(a.phase.kind).toBe('over')
    expect(a).toEqual(run())
  })

  test.each([2, 3, 6])('a %i-player game always finishes', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      const end = playOut(newGame(ids(players), [seed, 1, 2, 3], T0, DECK), (s, i) =>
        act(s, T0 + i * 1000),
      )
      expectFinished(end, players)
    }
  })

  test.each([2, 3, 6])('a %i-player game left to its timers finishes too', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      const end = playOut(newGame(ids(players), [players, seed, 4, 4], T0, DECK), (s) =>
        advance(s, deadlineOf(s)),
      )
      expectFinished(end, players)
    }
  })

  test.each([2, 3, 6])('a %i-player game with Decoy Traps in its windows finishes', (players) => {
    let alibis = 0
    let cancelled = 0
    for (let seed = 0; seed < 8; seed++) {
      const end = playOut(newGame(ids(players), [seed, 3, players, 5], T0, DECK), (s, i) =>
        act(s, T0 + i * 100),
      )
      expectFinished(end, players)
      alibis += end.log.filter((e) => e.type === 'alibi').length
      cancelled += end.log.filter((e) => e.type === 'cancelled').length
    }
    expect(alibis).toBeGreaterThan(0)
    expect(cancelled).toBeGreaterThan(0)
  })

  test.each([2, 3, 6])('a %i-player game mixing choices and timers finishes', (players) => {
    let effects = 0
    let took = 0
    for (let seed = 0; seed < 6; seed++) {
      const end = playOut(newGame(ids(players), [seed, seed, 7, 1], T0, DECK), (s, i) => {
        if (s.phase.kind === 'choice') effects++
        return (i + seed) % 4 === 0 ? advance(s, deadlineOf(s)) : act(s, deadlineOf(s) - 1)
      })
      expectFinished(end, players)
      took += end.log.filter((e) => e.type === 'took').length
    }
    expect(effects).toBeGreaterThan(5)
    expect(took).toBeGreaterThan(5)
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
    const mine = cards(CITY_TAX.kind, 2)
    const state = patch(table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0), {
      p1: { away: true },
      p3: { away: true },
    })
    const opened = settled(state, play('p0', mine[0].id), T0)
    expect(opened.phase).toMatchObject({ kind: 'choice', deadline: T0 + ownChoiceMs })
    const after = ok(applyAction(opened, away('p2'), T0 + 30))
    expect(hand(after, 0)).toHaveLength(1 + 3 * CITY_TAX.effect.each)
    expect(after.log.filter((e) => e.type === 'took').map((e) => e.at)).toEqual([
      T0 + 30,
      T0 + 30,
      T0 + 30,
    ])
    expect(after.turn.seat).toBe(1)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 30 + botDelayMs })
  })

  test('marking away a player who is choosing from a target finishes at once', () => {
    const [mine, theirs] = [cards(PICKPOCKET.kind, 2), cards(SELF, PICKPOCKET.effect.count + 2)]
    const opened = settled(
      table([mine, theirs, cards(SELF, 2)], 0, []),
      play('p0', mine[0].id, 'p1'),
      T0,
    )
    const after = ok(applyAction(opened, away('p0'), T0 + 40))
    expect(hand(after, 0)).toHaveLength(1 + PICKPOCKET.effect.count)
    expect(hand(after, 1)).toHaveLength(2)
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + 40 + turnMs })
  })

  test('marking away during a choice that still waits on someone here changes nothing else', () => {
    const mine = cards(CITY_TAX.kind, 2)
    const state = table([mine, cards(SELF, 4), cards(SELF, 4), cards(SELF, 4)], 0)
    const opened = settled(state, play('p0', mine[0].id), T0)
    let after = ok(applyAction(opened, away('p1'), T0 + 30))
    after = ok(applyAction(after, away('p0'), T0 + 31))
    expect(after.phase).toEqual(opened.phase)
    expect(after.rng).toEqual(opened.rng)
    expect(after.seats.map((s) => ({ ...s, away: false }))).toEqual(opened.seats)
  })

  test('a choice already waiting only on away seats is not hurried by an unrelated seat', () => {
    const mine = cards(CITY_TAX.kind, 2)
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

    const mine = cards(CITY_TAX.kind, 2)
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
    const lieLow: GameState = { ...base, turn: { seat: 0, bonusPlays: 1 } }
    const shortened = ok(applyAction(lieLow, away('p0'), T0))
    const played = advance(shortened, T0 + botDelayMs)
    expect(played.log.at(-1)).toMatchObject({ type: 'play', seat: 'p0', auto: true })
    const back = ok(applyAction(played, away('p0', false), T0 + botDelayMs + 10))
    expect(back.phase).toEqual(played.phase)
    const second = advance(back, T0 + botDelayMs + windowMs)
    expect(second.turn).toEqual({ seat: 0, bonusPlays: 0 })
    expect(second.phase).toEqual({
      kind: 'play',
      deadline: T0 + botDelayMs + windowMs + turnMs,
      optional: true,
    })
  })

  test('a present player who times out auto-plays at exactly turnMs', () => {
    const state = table([cards(SELF, 3), cards(SELF, 3), cards(SELF, 3)], 0)
    expect(advance(state, T0 + turnMs - 1)).toBe(state)
    const after = advance(state, T0 + turnMs)
    expect(after.log.at(-1)).toMatchObject({
      at: T0 + turnMs,
      type: 'play',
      seat: 'p0',
      auto: true,
    })
    expect(after.phase).toMatchObject({ kind: 'window', deadline: T0 + turnMs + windowMs })
  })

  test('never mutates its input', () => {
    const mine = cards(CITY_TAX.kind, 2)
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
      if (open?.kind === 'rarity' && i % 4 !== 0) {
        at = deadline - 1
        const rarity = (['common', 'rare', 'legendary'] as const)[i % 3]
        next = ok(applyAction(s, { type: 'pickRarity', seat: open.seat, rarity }, at))
      } else if (open?.kind === 'cards' && i % 4 !== 0) {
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
    const seat = state.seats[state.turn.seat]
    if (isAway(seat.id)) return config.botDelayMs
    return seat.firstTurnOver || phase.optional ? config.turnMs : config.firstTurnMs
  }
  if (phase.kind === 'choice') {
    if (phase.choices.every((c) => isAway(c.seat))) return config.botDelayMs
    const own = phase.choices.some((c) => c.kind === 'cards' && c.pickFrom === 'own-hand')
    if (own) return config.ownChoiceMs
    return phase.choices.some((c) => c.kind === 'cards') ? config.faceUpChoiceMs : config.choiceMs
  }
  return 0
}

describe('away players in whole games', () => {
  function allAway(players: number, seed: number[]): GameState {
    let s = newGame(ids(players), seed, T0, DECK)
    for (const id of ids(players)) s = ok(applyAction(s, away(id), T0))
    return s
  }

  test.each([2, 3, 6])('a %i-player game where every seat is away finishes quickly', (players) => {
    for (let seed = 0; seed < 4; seed++) {
      const { end } = drive(allAway(players, [seed, 5, 5, players]))
      expectFinished(end, players)
      const plays = end.log.filter((e) => e.type === 'play')
      expect(plays.every((e) => e.type === 'play' && e.auto)).toBe(true)
      expect(end.log.some((e) => e.type === 'alibi')).toBe(false)
      const took = end.log.at(-1)!.at - T0
      const { choices } = drive(allAway(players, [seed, 5, 5, players]))
      expect(took).toBeLessThanOrEqual(
        plays.length * (2 * botDelayMs + windowMs) + choices * botDelayMs,
      )
      expect(drive(allAway(players, [seed, 5, 5, players])).end).toEqual(end)
    }
  })

  test('a seat that drops mid-game is played for, then plays again once back', () => {
    const { end } = drive(newGame(ids(4), [3, 1, 4, 1], T0, DECK), {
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
    const start = newGame(ids(5), [2, 7, 1, 8], T0, DECK)
    const until = T0 + 40 * (turnMs + windowMs)
    const atOnce = advance(start, until)
    let stepped = start
    let elapsed = firstTurnMs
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

  test.each([2, 3, 6])(
    'a %i-player game mixing away seats, Decoy Traps and choices finishes',
    (n) => {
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
        const { end, alibis, choices } = drive(newGame(ids(n), [seed, n, 2, 9], T0, DECK), plan)
        expectFinished(end, n)
        alibiCount += alibis
        choiceCount += choices
        autos += end.log.filter((e) => e.type === 'play' && e.auto).length
      }
      expect(alibiCount).toBeGreaterThan(0)
      expect(choiceCount).toBeGreaterThan(0)
      expect(autos).toBeGreaterThan(0)
    },
  )
})
