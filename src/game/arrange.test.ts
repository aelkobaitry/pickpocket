import { CARD_DEFS } from './cards'
import type { Effect } from './cards'
import type { Card, DeckList } from './deck'
import { advance, applyAction, newGame } from './engine'
import type { ActionResult, ArrangeAction, GameState, PlayAction, Seat } from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { viewFor } from './view'

const T0 = 1_000_000
const SEED = [1, 2, 3, 4]
const { turnMs, windowMs } = DEFAULT_GAME_CONFIG
const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 4]))

const kindOf = (type: Effect['type']) => CARD_DEFS.find((d) => d.effect.type === type)!.kind
// Filler cards: a Dual Wield played alone does nothing.
const SELF = kindOf('double')
const DECOY = kindOf('cancel')
const PICKPOCKET = kindOf('take-chosen')
const BURGLE = kindOf('take-random')
const CITY_TAX = kindOf('collect')
const SHIELD = kindOf('shield')
const SCAVENGE = CARD_DEFS.find((d) => d.effect.type === 'draw-discard' && !d.effect.dropHand)!.kind

let nextCard = 0
function cards(kind: string, n = 1): Card[] {
  return Array.from({ length: n }, () => ({ id: `a${++nextCard}`, kind }))
}

function table(hands: Card[][], turn = 0, drawPile: Card[] = cards(SHIELD, 5)): GameState {
  const base = newGame(
    hands.map((_, i) => `p${i}`),
    SEED,
    T0,
    DECK,
  )
  return {
    ...base,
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

function patch(state: GameState, seats: Record<string, Partial<Seat>>): GameState {
  return { ...state, seats: state.seats.map((s) => ({ ...s, ...seats[s.id] })) }
}

function arrange(seat: string, order: string[]): ArrangeAction {
  return { type: 'arrange', seat, order }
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

function idsOf(list: readonly Card[]): string[] {
  return list.map((c) => c.id)
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeDeep)
    Object.freeze(value)
  }
  return value
}

describe('arrange', () => {
  test('puts the seat’s hand in the order given and changes nothing else', () => {
    const mine = cards(SELF, 4)
    const state = table([cards(SELF, 3), mine, cards(SELF, 3)], 0)
    const order = [mine[2], mine[0], mine[3], mine[1]].map((c) => c.id)
    const after = ok(applyAction(state, arrange('p1', order), T0 + 5))
    expect(hand(after, 1)).toEqual(order)
    expect(after.seats[1].hand[0]).toBe(mine[2])
    expect(after.log).toEqual(state.log)
    expect(after.phase).toEqual(state.phase)
    expect(after.turn).toEqual(state.turn)
    expect(after.rng).toEqual(state.rng)
    expect(after.seats.map((s, i) => (i === 1 ? null : s))).toEqual(
      state.seats.map((s, i) => (i === 1 ? null : s)),
    )
    expect(after.seats[1]).toEqual({ ...state.seats[1], hand: after.seats[1].hand })
  })

  test('works off turn, in a window and in a choice, without touching the deadline', () => {
    const mine = cards(PICKPOCKET, 2)
    const theirs = cards(SELF, 4)
    const state = table([mine, theirs, cards(SELF, 3)], 0)
    const reversed = idsOf(theirs).reverse()

    const window = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    expect(window.phase.kind).toBe('window')
    const inWindow = ok(applyAction(window, arrange('p1', reversed), T0 + 1))
    expect(hand(inWindow, 1)).toEqual(reversed)
    expect(inWindow.phase).toEqual(window.phase)

    const choice = advance(window, T0 + windowMs)
    expect(choice.phase.kind).toBe('choice')
    const inChoice = ok(applyAction(choice, arrange('p1', reversed), T0 + windowMs + 1))
    expect(hand(inChoice, 1)).toEqual(reversed)
    expect(inChoice.phase).toEqual(choice.phase)
    const mineNow = ok(applyAction(choice, arrange('p0', [mine[1].id]), T0 + windowMs + 1))
    expect(mineNow.phase).toEqual(choice.phase)
  })

  test('the player on turn may arrange without using up the play', () => {
    const mine = cards(SELF, 3)
    const state = table([mine, cards(SELF, 3)], 0)
    const order = idsOf(mine).reverse()
    const after = ok(applyAction(state, arrange('p0', order), T0 + 1))
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + turnMs })
    expect(ok(applyAction(after, play('p0', order[0]), T0 + 2)).phase.kind).toBe('window')
  })

  test('the same order again returns the state unchanged', () => {
    const state = table([cards(SELF, 3), cards(SELF, 3)], 0)
    expect(ok(applyAction(state, arrange('p1', hand(state, 1)), T0))).toBe(state)
  })

  test('refuses an order that is not a list of distinct ids', () => {
    const mine = cards(SELF, 3)
    const state = table([cards(SELF, 2), mine, cards(SELF, 2)], 0)
    const [a, b] = idsOf(mine)
    const bad: unknown[] = [[a, b, b], ['x', 'x'], 'abc', undefined, null, { 0: a }, [a, b, 3]]
    for (const order of bad) {
      const action = { type: 'arrange', seat: 'p1', order } as unknown as ArrangeAction
      expect(errorOf(applyAction(state, action, T0)), JSON.stringify(order)).toBe('bad-order')
    }
    expect(errorOf(applyAction(state, arrange('nobody', [a]), T0))).toBe('unknown-seat')
  })

  test('merges a stale order: ids no longer held are ignored, held cards left out go right', () => {
    const mine = cards(SELF, 4)
    const theirs = cards(SELF, 2)
    const state = table([theirs, mine, cards(SELF, 2)], 0)
    const [a, b, c, d] = idsOf(mine)
    const merged = ok(applyAction(state, arrange('p1', [c, 'gone', theirs[0].id, a]), T0))
    expect(hand(merged, 1)).toEqual([c, a, b, d])
    expect(hand(merged, 0)).toEqual(idsOf(theirs))
    expect(ok(applyAction(state, arrange('p1', [a, b]), T0))).toBe(state)
    expect(ok(applyAction(state, arrange('p1', []), T0))).toBe(state)
    expect(ok(applyAction(state, arrange('p1', ['gone']), T0))).toBe(state)
  })

  test('refuses an out seat and a finished game', () => {
    const state = patch(table([cards(SELF, 3), cards(SELF, 3), []], 0), { p2: { out: true } })
    expect(errorOf(applyAction(state, arrange('p2', []), T0))).toBe('seat-out')
    const over: GameState = { ...state, phase: { kind: 'over', winners: ['p0'], tie: false } }
    expect(errorOf(applyAction(over, arrange('p0', hand(over, 0)), T0))).toBe('game-over')
  })

  test('a seat with no cards that is still in may send the empty order', () => {
    const state = patch(table([cards(SELF, 3), cards(SELF, 3), []], 0), { p2: { out: false } })
    expect(ok(applyAction(state, arrange('p2', []), T0))).toBe(state)
  })

  test('settles passed deadlines first and merges the order into the hand that is left', () => {
    const state = table([cards(SELF, 3), cards(SELF, 3)], 0, [])
    // p0's turn timed out: a random card was played for it, so its old order has one card too many.
    const late = T0 + turnMs + 1
    const order = hand(state, 0).reverse()
    const after = ok(applyAction(state, arrange('p0', order), late))
    const left = hand(after, 0)
    expect(left).toHaveLength(2)
    expect(left).toEqual(order.filter((id) => left.includes(id)))
    expect(after.phase).toEqual(advance(state, late).phase)
  })

  test('never mutates its input', () => {
    const mine = cards(SELF, 3)
    const frozen = freezeDeep(table([cards(SELF, 3), mine], 0))
    const snapshot = structuredClone(frozen)
    ok(applyAction(frozen, arrange('p1', idsOf(mine).reverse()), T0))
    expect(frozen).toEqual(snapshot)
  })

  test('the owner’s view shows the hand in its order; others see only the count', () => {
    const mine = cards(SELF, 3)
    const state = table([cards(SELF, 3), mine, cards(SELF, 3)], 0)
    const order = [mine[1], mine[2], mine[0]]
    const after = ok(applyAction(state, arrange('p1', idsOf(order)), T0))
    expect(viewFor(after, 'p1').hand).toEqual(order)
    expect(viewFor(after, 'p0').seats[1].cardCount).toBe(3)
    expect(JSON.stringify(viewFor(after, 'p0'))).toEqual(JSON.stringify(viewFor(state, 'p0')))
  })
})

describe('cards that arrive go to the right end of an arranged hand', () => {
  test('the turn’s draw', () => {
    const mine = cards(SELF, 3)
    const drawPile = cards(BURGLE, 2)
    const state = table([cards(SELF, 3), mine], 0, drawPile)
    const order = idsOf(mine).reverse()
    const arranged = ok(applyAction(state, arrange('p1', order), T0))
    const played = ok(applyAction(arranged, play('p0', hand(state, 0)[0]), T0 + 1))
    const next = advance(played, T0 + 1 + windowMs)
    expect(next.turn.seat).toBe(1)
    expect(hand(next, 1)).toEqual([...order, drawPile[0].id])
  })

  test('a steal, which leaves the victim’s order as it was', () => {
    const mine = [...cards(BURGLE), ...cards(SELF, 3)]
    const theirs = cards(DECOY, 4)
    const state = table([mine, theirs, cards(SELF, 2)], 0, [])
    const myOrder = [mine[3], mine[0], mine[1], mine[2]].map((c) => c.id)
    const theirOrder = [theirs[2], theirs[0], theirs[3], theirs[1]].map((c) => c.id)
    let s = ok(applyAction(state, arrange('p0', myOrder), T0))
    s = ok(applyAction(s, arrange('p1', theirOrder), T0))
    s = ok(applyAction(s, play('p0', mine[0].id, 'p1'), T0 + 1))
    s = advance(s, T0 + 1 + windowMs)
    // The face-down places follow the victim's order, so these are its third and first cards.
    const spots = [[2, 0]]
    const after = ok(applyAction(s, { type: 'choose', seat: 'p0', spots }, T0 + 2 + windowMs))
    const kept = myOrder.filter((id) => id !== mine[0].id)
    const taken = [theirOrder[2], theirOrder[0]]
    expect(hand(after, 0)).toEqual([...kept, ...taken])
    expect(hand(after, 1)).toEqual([theirOrder[1], theirOrder[3]])
  })

  test('a card given in a City Tax', () => {
    const mine = [...cards(CITY_TAX), ...cards(SELF, 3)]
    const theirs = cards(DECOY, 3)
    const state = table([mine, theirs], 0)
    const myOrder = [mine[2], mine[1], mine[0], mine[3]].map((c) => c.id)
    let s = ok(applyAction(state, arrange('p0', myOrder), T0))
    s = advance(ok(applyAction(s, play('p0', mine[0].id), T0 + 1)), T0 + 1 + windowMs)
    s = ok(applyAction(s, { type: 'choose', seat: 'p1', cardIds: [theirs[1].id] }, T0 + 20_000))
    expect(hand(s, 0)).toEqual([...myOrder.filter((id) => id !== mine[0].id), theirs[1].id])
  })

  test('cards drawn from the discard pile', () => {
    const mine = [...cards(SCAVENGE), ...cards(SELF, 2)]
    const state = { ...table([mine, cards(SELF, 3)], 0), discard: cards(DECOY, 4) }
    const myOrder = [mine[2], mine[0], mine[1]].map((c) => c.id)
    let s = ok(applyAction(state, arrange('p0', myOrder), T0))
    s = advance(ok(applyAction(s, play('p0', mine[0].id), T0 + 1)), T0 + 1 + windowMs)
    expect(hand(s, 0).slice(0, 2)).toEqual([mine[2].id, mine[1].id])
    expect(hand(s, 0)).toHaveLength(2 + 2)
  })

  test('a Pickpocket pick still lists the target’s cards in id order, not as arranged', () => {
    const mine = cards(PICKPOCKET, 2)
    const theirs = cards(SELF, 4)
    const state = table([mine, theirs, cards(SELF, 3)], 0)
    const order = [theirs[3], theirs[1], theirs[0], theirs[2]].map((c) => c.id)
    let s = ok(applyAction(state, arrange('p1', order), T0))
    s = advance(ok(applyAction(s, play('p0', mine[0].id, 'p1'), T0 + 1)), T0 + 1 + windowMs)
    const view = viewFor(s, 'p0')
    expect(view.phase.kind === 'choice' && view.phase.mine).toMatchObject({
      kind: 'cards',
      from: 'p1',
      cards: theirs,
    })
  })
})
