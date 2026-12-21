import { CARD_DEFS, cardDef } from './cards'
import type { Effect } from './cards'
import type { Card, DeckList } from './deck'
import { advance, applyAction, legalTargets, newGame } from './engine'
import type { ActionResult, GameState, LogEntry, Phase, PlayAction, Seat } from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { pickLeftmost } from '../test/blindPicks'
import { viewFor } from './view'
import { canCounterAmong } from './window'

// The six deprecated cards start switched off in the pool, so these tests deal them in themselves.
const T0 = 1_000_000
const SEED = [5, 6, 7, 8]
const { turnMs, windowMs, ownChoiceMs, botDelayMs } = DEFAULT_GAME_CONFIG
const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 4]))

const defOf = (pick: (effect: Effect) => boolean) => CARD_DEFS.find((d) => pick(d.effect))!
const kindOf = (type: Effect['type']) => defOf((e) => e.type === type).kind
const RECYCLE = defOf((e) => e.type === 'all-discard')
const RAPID = defOf((e) => e.type === 'copy-chain' && e.move === 'take')
const WILDFIRE = defOf((e) => e.type === 'copy-chain' && e.move === 'discard')
const UPPERCUT = defOf((e) => e.type === 'discard-random' && e.bigHand !== undefined)
const SWITCHEROO = kindOf('swap')
const COMBO = defOf((e) => e.type === 'combo')
const COUNTER = kindOf('reflect')
const DECOY = kindOf('cancel')
const WIELD = kindOf('double')
const SHIELD = kindOf('shield')
const BURGLE = kindOf('take-random')
const BURN = defOf((e) => e.type === 'discard-random' && !e.floor && !e.bigHand).kind
const PLANNING = kindOf('extra-turn')
const DEPRECATED = [RECYCLE.kind, RAPID.kind, WILDFIRE.kind, UPPERCUT.kind, SWITCHEROO, COMBO.kind]

const recycle = RECYCLE.effect as Extract<Effect, { type: 'all-discard' }>
const wildfire = WILDFIRE.effect as Extract<Effect, { type: 'copy-chain' }>
const uppercut = UPPERCUT.effect as Extract<Effect, { type: 'discard-random' }>
const combo = COMBO.effect as Extract<Effect, { type: 'combo' }>

let nextCard = 0
function cards(kind: string, n = 1): Card[] {
  return Array.from({ length: n }, () => ({ id: `d${++nextCard}`, kind }))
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

function patch(state: GameState, seats: Record<string, Partial<Seat>>): GameState {
  return { ...state, seats: state.seats.map((s) => ({ ...s, ...seats[s.id] })) }
}

function play(
  seat: string,
  cardId: string,
  target?: string,
  more: Partial<PlayAction> = {},
): PlayAction {
  return { type: 'play', seat, cardId, ...(target === undefined ? {} : { target }), ...more }
}

function ok(result: ActionResult): GameState {
  if (!result.ok) throw new Error(`Expected ok, got ${result.error}`)
  return result.state
}

function errorOf(result: ActionResult): string | undefined {
  return result.ok ? undefined : result.error
}

function ids(list: readonly Card[]): string[] {
  return list.map((c) => c.id)
}

function hand(state: GameState, seat: number): string[] {
  return ids(state.seats[seat].hand)
}

function close(state: GameState): GameState {
  if (state.phase.kind !== 'window') throw new Error(`Expected a window, got ${state.phase.kind}`)
  return pickLeftmost(advance(state, state.phase.deadline), state.phase.deadline)
}

// Lets every pick run out, so the engine picks at random.
function runOut(state: GameState): GameState {
  let s = state
  while (s.phase.kind === 'choice') s = advance(s, s.phase.deadline)
  return s
}

function choiceOf(state: GameState): Extract<Phase, { kind: 'choice' }> {
  if (state.phase.kind !== 'choice') throw new Error(`Expected a choice, got ${state.phase.kind}`)
  return state.phase
}

function windowOf(state: GameState): Extract<Phase, { kind: 'window' }> {
  if (state.phase.kind !== 'window') throw new Error(`Expected a window, got ${state.phase.kind}`)
  return state.phase
}

function since(before: GameState, after: GameState): LogEntry[] {
  return after.log.slice(before.log.length)
}

const counter = (seat: string, cardId: string) => ({ type: 'counter' as const, seat, cardId })
const alibi = (seat: string, cardId: string) => ({ type: 'alibi' as const, seat, cardId })
const choose = (seat: string, cardIds: string[]) => ({ type: 'choose' as const, seat, cardIds })

describe('the deprecated cards', () => {
  // Card.test.tsx checks every card id has its picture.
  test('use the ids their pictures are saved under', () => {
    expect(DEPRECATED).toEqual([
      'recycle',
      'rapid-strikes',
      'wildfire',
      'blazing-uppercut',
      'switcheroo',
      'full-combo',
    ])
  })

  test.each(DEPRECATED)('a Decoy Trap cancels %s and nothing moves', (kind) => {
    const mine = [...cards(kind), ...cards(BURGLE, 3)]
    const theirs = [...cards(DECOY), ...cards(BURGLE, 3)]
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const def = cardDef(kind)
    const target = def.targeting === 'player' ? 'p1' : undefined
    const more = def.secondTarget ? { secondTarget: 'p2' } : {}
    const opened = ok(applyAction(state, play('p0', mine[0].id, target, more), T0))
    const cancelled = ok(applyAction(opened, alibi('p1', theirs[0].id), T0 + 1))
    const after = close(cancelled)
    expect(since(cancelled, after)[0]).toMatchObject({ type: 'cancelled', seat: 'p0' })
    expect(after.phase.kind).toBe('play')
    expect(hand(after, 0)).toEqual(ids(mine.slice(1)))
    expect(hand(after, 1)).toEqual(ids(theirs.slice(1)))
    expect(after.seats[2].hand).toHaveLength(3)
  })

  test.each(DEPRECATED.filter((kind) => cardDef(kind).targeting === 'player'))(
    '%s can not be aimed at a shielded player',
    (kind) => {
      const mine = [...cards(kind), ...cards(BURGLE, 2)]
      const state = patch(table([mine, cards(BURGLE, 3), cards(BURGLE, 3)], 0, []), {
        p1: { shielded: true },
      })
      const more = cardDef(kind).secondTarget ? { secondTarget: 'p2' } : {}
      expect(errorOf(applyAction(state, play('p0', mine[0].id, 'p1', more), T0))).toBe(
        'illegal-target',
      )
      expect(legalTargets(state, 'p0')).toEqual(['p2'])
    },
  )
})

describe('Recycle', () => {
  test('everyone in, the player too, picks a card to discard; then the player draws from the pile', () => {
    const mine = [...cards(RECYCLE.kind), ...cards(BURGLE, 2)]
    const second = cards(BURN, 3)
    const shielded = cards(BURGLE, 3)
    const single = cards(PLANNING)
    const state = patch(table([mine, second, shielded, single, []], 0, []), {
      p2: { shielded: true },
    })
    const opened = ok(applyAction(state, play('p0', mine[0].id), T0))
    expect(canCounterAmong(opened.seats, windowOf(opened).played, [], 'p1')).toBe(true)
    expect(canCounterAmong(opened.seats, windowOf(opened).played, [], 'p2')).toBe(false)
    const asked = close(opened)
    const phase = choiceOf(asked)
    expect(phase.deadline).toBe(T0 + windowMs + ownChoiceMs)
    expect(phase.choices).toEqual([
      { kind: 'cards', seat: 'p0', pickFrom: 'own-hand', count: recycle.each, discard: true },
      { kind: 'cards', seat: 'p1', pickFrom: 'own-hand', count: recycle.each, discard: true },
    ])
    // Holding only one card, p3 had nothing to choose: it went straight away.
    expect(since(opened, asked)).toEqual([
      { at: T0 + windowMs, type: 'burned', seat: 'p3', cards: single },
    ])
    expect(asked.seats[3].hand).toEqual([])

    const view = viewFor(asked, 'p1')
    if (view.phase.kind !== 'choice') throw new Error('Expected a choice view')
    expect(view.phase.mine).toEqual({ kind: 'cards', count: 1, from: 'p1', cards: second })
    expect(view.phase.choices.every((c) => c.own)).toBe(true)

    const one = ok(applyAction(asked, choose('p1', [second[2].id]), T0 + 9_000))
    const after = ok(applyAction(one, choose('p0', [mine[1].id]), T0 + 9_500))
    const log = since(asked, after)
    expect(log.slice(0, 2)).toEqual([
      { at: T0 + 9_500, type: 'burned', seat: 'p0', cards: [mine[1]] },
      { at: T0 + 9_500, type: 'burned', seat: 'p1', cards: [second[2]] },
    ])
    // The pile held the Recycle and three discards; the player draws 3 of the 4.
    expect(log[2]).toMatchObject({ type: 'drew', seat: 'p0', count: recycle.draw })
    expect(after.seats[0].hand).toHaveLength(1 + recycle.draw)
    expect(after.discard).toHaveLength(1)
    expect(hand(after, 1)).toEqual(ids(second.slice(0, 2)))
    expect(hand(after, 2)).toEqual(ids(shielded))
    expect(after.turn.seat).toBe(1)
    expect(after.seats[3].out).toBe(true)
  })

  test('a pick left to run out is made at random and counts as a missed turn', () => {
    const mine = [...cards(RECYCLE.kind), ...cards(BURGLE, 2)]
    const state = table([mine, cards(BURN, 3), cards(BURN, 3)], 0, [])
    const asked = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    const after = advance(asked, choiceOf(asked).deadline)
    expect(after.seats.map((s) => s.away)).toEqual([true, true, true])
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.seats[2].hand).toHaveLength(2)
    expect(after.seats[0].hand).toHaveLength(1 + recycle.draw)
  })

  test('turned, the Counterattacker and the original player discard, and the Counterattacker draws', () => {
    const mine = [...cards(RECYCLE.kind), ...cards(BURGLE, 3)]
    const theirs = [...cards(COUNTER), ...cards(BURN, 3)]
    const others = cards(BURGLE, 3)
    const state = table([mine, theirs, others], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id), T0))
    const countered = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    const asked = close(countered)
    expect(choiceOf(asked)).toMatchObject({
      strike: { player: 'p1', target: 'p0', turned: true },
      choices: [
        { seat: 'p0', pickFrom: 'own-hand', discard: true },
        { seat: 'p1', pickFrom: 'own-hand', discard: true },
      ],
    })
    let after = ok(applyAction(asked, choose('p0', [mine[1].id]), T0 + 2_000))
    after = ok(applyAction(after, choose('p1', [theirs[1].id]), T0 + 3_000))
    expect(hand(after, 0)).toEqual(ids(mine.slice(2)))
    expect(after.seats[1].hand).toHaveLength(2 + recycle.draw)
    expect(hand(after, 2)).toEqual(ids(others))
    expect(after.log.at(-1)).toMatchObject({ type: 'turn', seat: 'p1' })
  })

  test('under No Retreat everyone still discards, but the player draws nothing', () => {
    const mine = [...cards(RECYCLE.kind), ...cards(BURGLE)]
    const state = patch(table([mine, cards(BURN, 2), cards(BURN, 2)], 0, []), {
      p0: { noDraw: true },
    })
    const asked = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    // p0's one card went at once; the others pick.
    expect(choiceOf(asked).choices.map((c) => c.seat)).toEqual(['p1', 'p2'])
    const after = advance(asked, choiceOf(asked).deadline)
    expect(after.log.some((e) => e.type === 'drew')).toBe(false)
    expect(after.discard).toHaveLength(4)
  })

  test('with nobody holding a card it still draws, with no pick to wait for', () => {
    const mine = cards(RECYCLE.kind)
    const state = table([mine, [], []], 0, cards(BURGLE, 3))
    const withPile = {
      ...state,
      discard: cards(BURN, 5),
      seats: state.seats.map((s) => ({ ...s, out: false })),
    }
    const after = close(ok(applyAction(withPile, play('p0', mine[0].id), T0)))
    expect(after.seats[0].hand).toHaveLength(recycle.draw)
    expect(after.phase.kind).not.toBe('choice')
  })

  test('with a Dual Wield, everyone discards and the player draws twice', () => {
    const mine = [...cards(RECYCLE.kind), ...cards(WIELD), ...cards(BURGLE, 3)]
    const state = table([mine, cards(BURN, 4), cards(BURN, 4)], 0, [])
    const opened = ok(
      applyAction(state, play('p0', mine[0].id, undefined, { with: mine[1].id }), T0),
    )
    const first = close(opened)
    expect(choiceOf(first).repeats).toBe(1)
    const second = advance(first, choiceOf(first).deadline)
    // Marked away by the first run-out, they now get only the bot delay.
    expect(choiceOf(second).deadline).toBe(choiceOf(first).deadline + botDelayMs)
    const after = advance(second, choiceOf(second).deadline)
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.log.filter((e) => e.type === 'drew')).toHaveLength(2)
  })
})

describe('Rapid Strikes', () => {
  test('repeats while the player holds another copy of the card it took', () => {
    const mine = [...cards(RAPID.kind), ...cards(BURGLE)]
    const theirs = cards(BURGLE, 4)
    const state = table([mine, theirs, cards(BURN, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[1].hand).toEqual([])
    // Each repeat is its own face-down pick, logged on its own.
    const took = since(state, after).filter((e) => e.type === 'took')
    expect(took).toHaveLength(4)
    for (const entry of took) {
      expect(entry).toMatchObject({ seat: 'p0', from: 'p1', count: 1 })
    }
    expect(after.seats[1].out).toBe(true)
  })

  test('stops after a card with no copy in the player’s hand', () => {
    const mine = [...cards(RAPID.kind), ...cards(BURGLE, 2)]
    const theirs = cards(BURN, 4)
    const state = table([mine, theirs, cards(BURN, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[1].hand).toHaveLength(3)
    expect(after.seats[0].hand).toHaveLength(3)
  })

  test('a card taken earlier in the chain counts as a copy', () => {
    for (let seed = 0; seed < 20; seed++) {
      const mine = [...cards(RAPID.kind), ...cards(SHIELD)]
      const theirs = [...cards(BURN, 2), ...cards(BURGLE, 2)]
      const base = table([mine, theirs, cards(BURN, 3)], 0, [])
      const state = { ...base, rng: newGame(['a', 'b'], [seed, 1, 1, 1], T0, DECK).rng }
      const after = runOut(
        advance(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)), T0 + windowMs),
      )
      const taken = since(state, after).flatMap((e) => (e.type === 'took' ? e.cards! : []))
      const copied = taken.map((card, i) =>
        [...mine.slice(1), ...taken.slice(0, i)].some((c) => c.kind === card.kind),
      )
      expect(copied.slice(0, -1).every(Boolean)).toBe(true)
      if (after.seats[1].hand.length > 0) expect(copied.at(-1)).toBe(false)
    }
  })

  test('turned, the Counterattacker takes from the original player, matched to their own hand', () => {
    const mine = [...cards(RAPID.kind), ...cards(BURN, 3)]
    const theirs = [...cards(COUNTER), ...cards(BURN)]
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    const after = close(ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1)))
    expect(after.seats[0].hand).toEqual([])
    expect(after.seats[1].hand).toHaveLength(4)
    expect(after.seats[2].hand).toHaveLength(3)
  })
})

describe('Wildfire', () => {
  test('discards 2 and repeats while the player holds a copy of both', () => {
    const mine = [...cards(WILDFIRE.kind), ...cards(BURN)]
    const theirs = cards(BURN, 5)
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[1].hand).toEqual([])
    const burned = since(state, after).filter((e) => e.type === 'burned')
    expect(burned.map((e) => e.type === 'burned' && e.cards.length)).toEqual([2, 2, 1])
    for (const entry of burned) expect(entry).toMatchObject({ seat: 'p1' })
    expect(after.discard).toHaveLength(1 + theirs.length)
  })

  test('with no copy, discards just 2', () => {
    const mine = [...cards(WILDFIRE.kind), ...cards(BURGLE)]
    const state = table([mine, cards(BURN, 5), cards(BURGLE, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[1].hand).toHaveLength(5 - wildfire.count)
  })

  test('repeats only when every discarded card has a copy in the player’s hand', () => {
    for (let seed = 0; seed < 20; seed++) {
      const mine = [...cards(WILDFIRE.kind), ...cards(BURN), ...cards(BURGLE)]
      const theirs = [...cards(BURN, 3), ...cards(BURGLE, 2), ...cards(SHIELD, 3)]
      const base = table([mine, theirs, cards(BURGLE, 3)], 0, [])
      const state = { ...base, rng: newGame(['a', 'b'], [seed, 2, 2, 2], T0, DECK).rng }
      const after = runOut(
        advance(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)), T0 + windowMs),
      )
      const rounds = since(state, after).flatMap((e) =>
        e.type === 'burned' && e.seat === 'p1' ? [e.cards] : [],
      )
      expect(rounds.length).toBeGreaterThan(0)
      const copied = (round: Card[]) => round.every((c) => c.kind !== SHIELD)
      for (const round of rounds.slice(0, -1)) expect(copied(round)).toBe(true)
      if (after.seats[1].hand.length > 0) expect(copied(rounds.at(-1)!)).toBe(false)
    }
  })
})

describe('Blazing Uppercut', () => {
  test.each([
    [7, uppercut.count],
    [uppercut.bigHand!.atLeast - 1, uppercut.count],
    [uppercut.bigHand!.atLeast, uppercut.bigHand!.count],
    [12, uppercut.bigHand!.count],
    [1, 1],
  ])('a target holding %i cards loses %i', (held, lost) => {
    const mine = [...cards(UPPERCUT.kind), ...cards(BURGLE)]
    const state = table([mine, cards(BURN, held), cards(BURGLE, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[1].hand).toHaveLength(held - lost)
    expect(since(state, after).find((e) => e.type === 'burned')).toMatchObject({ seat: 'p1' })
  })

  test('turned, the original player loses the cards', () => {
    const mine = [...cards(UPPERCUT.kind), ...cards(BURGLE, 8)]
    const theirs = [...cards(COUNTER), ...cards(BURN, 3)]
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    const after = close(ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1)))
    expect(after.seats[0].hand).toHaveLength(8 - uppercut.bigHand!.count)
    expect(after.seats[1].hand).toHaveLength(3)
  })
})

describe('Switcheroo', () => {
  test('swaps the two hands, and each side’s log names only the cards it got', () => {
    const mine = [...cards(SWITCHEROO), ...cards(BURGLE, 2)]
    const theirs = cards(BURN, 5)
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(hand(after, 0)).toEqual(ids(theirs))
    expect(hand(after, 1)).toEqual(ids(mine.slice(1)))
    expect(since(state, after).filter((e) => e.type === 'took')).toEqual([
      { at: T0 + windowMs, type: 'took', seat: 'p0', from: 'p1', count: 5, cards: theirs },
      { at: T0 + windowMs, type: 'took', seat: 'p1', from: 'p0', count: 2, cards: mine.slice(1) },
    ])
    const watcher = viewFor(after, null).log.filter((e) => e.type === 'took')
    expect(watcher.every((e) => e.type === 'took' && e.cards === undefined)).toBe(true)
    const p0 = viewFor(after, 'p0').log.filter((e) => e.type === 'took')
    expect(p0.map((e) => e.type === 'took' && e.cards?.length)).toEqual([5, undefined])
  })

  test('each side gets the other hand in id order, not in the order its cards arrived', () => {
    const mine = [...cards(SWITCHEROO), ...cards(BURGLE, 3).reverse()]
    const theirs = cards(BURN, 4).reverse()
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    const gotTheirs = [...theirs].reverse()
    const gotMine = mine.slice(1).reverse()
    expect(hand(after, 0)).toEqual(ids(gotTheirs))
    expect(hand(after, 1)).toEqual(ids(gotMine))
    for (const [seat, got] of [
      ['p0', gotTheirs],
      ['p1', gotMine],
    ] as const) {
      const view = viewFor(after, seat)
      expect(view.hand).toEqual(got)
      const took = view.log.find((e) => e.type === 'took' && e.seat === seat)
      expect(took).toMatchObject({ cards: got })
    }
  })

  test('played as the last card, it leaves the target empty, out when the turn ends', () => {
    const mine = cards(SWITCHEROO)
    const state = table([mine, cards(BURN, 4), cards(BURGLE, 3)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[0].hand).toHaveLength(4)
    expect(after.seats[1]).toMatchObject({ hand: [], out: true })
  })

  test('turned, the hands of the original player and the Counterattacker swap, and nobody else’s', () => {
    const mine = [...cards(SWITCHEROO), ...cards(BURGLE, 2)]
    const theirs = [...cards(COUNTER), ...cards(BURN, 4)]
    const others = cards(BURGLE, 3)
    const state = table([mine, theirs, others], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    const after = close(ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1)))
    expect(since(opened, after)[1]).toMatchObject({ type: 'turned', seat: 'p1', target: 'p0' })
    expect(hand(after, 0)).toEqual(ids(theirs.slice(1)))
    expect(hand(after, 1)).toEqual(ids(mine.slice(1)))
    expect(hand(after, 2)).toEqual(ids(others))
  })

  test('with a Dual Wield, it swaps twice with the same player, back where it began', () => {
    const mine = [...cards(SWITCHEROO), ...cards(WIELD), ...cards(BURGLE, 2)]
    const theirs = cards(BURN, 5)
    const state = table([mine, theirs, cards(BURGLE, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1', { with: mine[1].id }), T0))
    const after = close(opened)
    expect(hand(after, 0)).toEqual(ids(mine.slice(2)))
    expect(hand(after, 1)).toEqual(ids(theirs))
    expect(since(opened, after).filter((e) => e.type === 'took')).toHaveLength(4)
  })
})

describe('Full Combo', () => {
  function comboTable() {
    const mine = [...cards(COMBO.kind), ...cards(BURGLE, 2)]
    const first = [...cards(COUNTER), ...cards(BURN, 3)]
    const second = [...cards(COUNTER), ...cards(BURGLE, 3)]
    const fourth = cards(SHIELD, 3)
    const state = table([mine, first, second, fourth], 0, [])
    const pile = { ...state, discard: cards(PLANNING, 2) }
    return { mine, first, second, fourth, state: pile }
  }

  test('takes from one player, discards from a second, then draws from the pile', () => {
    const { mine, first, second, fourth, state } = comboTable()
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }), T0))
    expect(windowOf(opened).played).toMatchObject({ target: 'p1', secondTarget: 'p2' })
    expect(opened.log.at(-1)).toMatchObject({ type: 'play', target: 'p1', secondTarget: 'p2' })
    const after = close(opened)
    const log = since(opened, after)
    expect(log[0]).toMatchObject({ type: 'took', seat: 'p0', from: 'p1', count: combo.take })
    expect(log[1]).toMatchObject({ type: 'burned', seat: 'p2' })
    expect(log[2]).toMatchObject({ type: 'drew', seat: 'p0', count: combo.draw })
    expect(after.seats[0].hand).toHaveLength(2 + combo.take + combo.draw)
    expect(after.seats[1].hand).toHaveLength(first.length - combo.take)
    expect(after.seats[2].hand).toHaveLength(second.length - combo.discard)
    expect(hand(after, 3)).toEqual(ids(fourth))
  })

  test('the second player may be the first one again', () => {
    const { mine, first, state } = comboTable()
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1', { secondTarget: 'p1' }), T0))
    const after = close(opened)
    expect(after.seats[1].hand).toHaveLength(first.length - combo.take - combo.discard)
  })

  test('needs both players while anyone can be targeted, and checks each', () => {
    const { mine, state } = comboTable()
    const go = (target?: string, more: Partial<PlayAction> = {}) =>
      errorOf(applyAction(state, play('p0', mine[0].id, target, more), T0))
    expect(go('p1')).toBe('target-required')
    expect(go(undefined, { secondTarget: 'p1' })).toBe('target-required')
    expect(go('p1', { secondTarget: 'p0' })).toBe('illegal-target')
    expect(go('p1', { secondTarget: 'p9' })).toBe('illegal-target')
    const shielded = patch(state, { p2: { shielded: true } })
    expect(
      errorOf(applyAction(shielded, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }), T0)),
    ).toBe('illegal-target')
    const burgle = state.seats[0].hand[1]
    expect(
      errorOf(applyAction(state, play('p0', burgle.id, 'p1', { secondTarget: 'p2' }), T0)),
    ).toBe('no-target-allowed')
  })

  test('with nobody to target it is played at nobody and still draws', () => {
    const { mine, state } = comboTable()
    const lone = patch(state, {
      p1: { shielded: true },
      p2: { shielded: true },
      p3: { shielded: true },
    })
    const after = close(ok(applyAction(lone, play('p0', mine[0].id), T0)))
    expect(after.seats[0].hand).toHaveLength(2 + combo.draw)
  })

  test('both players it hits may Counterattack; turned, only its player is hit, by both parts', () => {
    const { mine, first, second, fourth, state } = comboTable()
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }), T0))
    const { played } = windowOf(opened)
    expect(['p1', 'p2', 'p3'].map((id) => canCounterAmong(opened.seats, played, [], id))).toEqual([
      true,
      true,
      false,
    ])
    const turned = ok(applyAction(opened, counter('p2', second[0].id), T0 + 1))
    expect(errorOf(applyAction(turned, counter('p1', first[0].id), T0 + 2))).toBe('not-targeted')
    const after = close(turned)
    expect(since(turned, after)[0]).toMatchObject({ type: 'turned', seat: 'p2', target: 'p0' })
    expect(after.seats[0].hand).toHaveLength(2 - combo.take - combo.discard)
    expect(after.seats[2].hand).toHaveLength(3 + combo.take + combo.draw)
    expect(hand(after, 1)).toEqual(ids(first))
    expect(hand(after, 3)).toEqual(ids(fourth))
  })

  test('turned back by its player, both parts land on the Counterattacker, and the other player is left alone', () => {
    const { first, second, fourth, state } = comboTable()
    const mine = [...cards(COMBO.kind), ...cards(COUNTER), ...cards(BURGLE, 2)]
    const start = patch(state, { p0: { hand: mine } })
    const opened = ok(applyAction(start, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }), T0))
    const turned = ok(applyAction(opened, counter('p2', second[0].id), T0 + 1))
    const back = ok(applyAction(turned, counter('p0', mine[1].id), T0 + 2))
    const after = close(back)
    expect(since(back, after)[0]).toMatchObject({ type: 'turned', seat: 'p0', target: 'p2' })
    expect(after.seats[2].hand).toHaveLength(3 - combo.take - combo.discard)
    expect(after.seats[0].hand).toHaveLength(2 + combo.take + combo.draw)
    expect(hand(after, 1)).toEqual(ids(first))
    expect(hand(after, 3)).toEqual(ids(fourth))
  })

  test('under No Retreat it draws nothing', () => {
    const { mine, state } = comboTable()
    const noDraw = patch(state, { p0: { noDraw: true } })
    const after = close(
      ok(applyAction(noDraw, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }), T0)),
    )
    expect(after.log.some((e) => e.type === 'drew')).toBe(false)
  })

  test('with a Dual Wield, both strikes keep both players', () => {
    const mine = [...cards(COMBO.kind), ...cards(WIELD)]
    const state = table([mine, cards(BURN, 4), cards(BURGLE, 4), cards(SHIELD, 3)], 0, [])
    const more = { secondTarget: 'p2', with: mine[1].id }
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1', more), T0)))
    expect(after.seats[1].hand).toHaveLength(4 - 2 * combo.take)
    expect(after.seats[2].hand).toHaveLength(4 - 2 * combo.discard)
    expect(after.seats[3].hand).toHaveLength(3)
  })

  test('played when time runs out, it gets two random players', () => {
    const mine = cards(COMBO.kind)
    const state = table([mine, cards(BURN, 4), cards(BURGLE, 4)], 0, [])
    const timedOut = advance(state, T0 + turnMs)
    const entry = timedOut.log.find((e) => e.type === 'play')
    expect(entry).toMatchObject({ auto: true, card: mine[0] })
    if (entry?.type !== 'play') throw new Error('Expected a play')
    expect(['p1', 'p2']).toContain(entry.target)
    expect(['p1', 'p2']).toContain(entry.secondTarget)
  })

  test('views show both players on the play and in the log', () => {
    const { mine, state } = comboTable()
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }), T0))
    const view = viewFor(opened, null)
    if (view.phase.kind !== 'window') throw new Error('Expected a window view')
    expect(view.phase.played).toMatchObject({ target: 'p1', secondTarget: 'p2' })
    expect(view.log.at(-1)).toMatchObject({ type: 'play', target: 'p1', secondTarget: 'p2' })
  })
})

describe('whole games with the deprecated cards switched on', () => {
  const deck: DeckList = {
    ...Object.fromEntries(DEPRECATED.map((kind) => [kind, 5])),
    [DECOY]: 4,
    [COUNTER]: 3,
    [WIELD]: 3,
    [SHIELD]: 3,
  }

  test.each([2, 3, 4, 6])('%i players, every pick left to run out, always finish', (players) => {
    for (let seed = 0; seed < 6; seed++) {
      let s = newGame(
        Array.from({ length: players }, (_, i) => `s${i}`),
        [seed, players, 3, 3],
        T0,
        deck,
      )
      for (let i = 0; i < 4000 && s.phase.kind !== 'over'; i++) {
        s = advance(s, (s.phase as { deadline: number }).deadline)
      }
      expect(s.phase.kind).toBe('over')
    }
  })

  test('players who answer and counter still reach the end', () => {
    for (let seed = 0; seed < 8; seed++) {
      let s = newGame(['a', 'b', 'c', 'd'], [seed, 4, 4, 4], T0, deck)
      for (let i = 0; i < 4000 && s.phase.kind !== 'over'; i++) s = step(s, i)
      expect(s.phase.kind).toBe('over')
    }
  })

  function step(s: GameState, i: number): GameState {
    const phase = s.phase
    if (phase.kind === 'over') return s
    const now = phase.deadline - 1
    if (phase.kind === 'play') {
      const seat = s.seats[s.turn.seat]
      const card = seat.hand[i % seat.hand.length]
      const legal = legalTargets(s, seat.id)
      const def = cardDef(card.kind)
      if (def.targeting !== 'player' || legal.length === 0) {
        return ok(applyAction(s, play(seat.id, card.id), now))
      }
      const more = def.secondTarget ? { secondTarget: legal[(i + 1) % legal.length] } : {}
      return ok(applyAction(s, play(seat.id, card.id, legal[i % legal.length], more), now))
    }
    if (phase.kind === 'window') {
      const hit = s.seats.find(
        (x) =>
          !x.out &&
          x.hand.some((c) => c.kind === COUNTER) &&
          canCounterAmong(s.seats, phase.played, phase.alibis, x.id),
      )
      if (hit && phase.alibis.length === 0 && i % 2 === 0) {
        const cardId = hit.hand.find((c) => c.kind === COUNTER)!.id
        return ok(applyAction(s, counter(hit.id, cardId), now))
      }
      return advance(s, phase.deadline)
    }
    const open = phase.choices.find((c) => c.picked === undefined)
    if (open?.kind === 'cards' && i % 3 !== 0) {
      const from = open.pickFrom === 'own-hand' ? open.seat : open.pickFrom.seat
      const pool = s.seats.find((x) => x.id === from)!.hand
      return ok(applyAction(s, choose(open.seat, ids(pool.slice(0, open.count))), now))
    }
    return advance(s, phase.deadline)
  }
})
