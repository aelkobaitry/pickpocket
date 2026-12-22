import { CARD_DEFS, cardDef } from './cards'
import type { Effect } from './cards'
import type { Card, DeckList } from './deck'
import { advance, applyAction, newGame } from './engine'
import type { ActionResult, GameState, LogEntry, Phase, PlayAction, Seat } from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { pickLeftmost } from '../test/blindPicks'
import { viewFor } from './view'
import { canCounterAmong, windowOutcome } from './window'

const T0 = 1_000_000
const SEED = [1, 2, 3, 4]
const { turnMs, windowMs, choiceMs, faceUpChoiceMs, ownChoiceMs, botDelayMs } = DEFAULT_GAME_CONFIG
const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 4]))

const kindOf = (type: Effect['type']) => CARD_DEFS.find((d) => d.effect.type === type)!.kind
const COUNTER = kindOf('reflect')
const DECOY = kindOf('cancel')
const WIELD = kindOf('double')
const PLANNING = kindOf('extra-turn')
const RETREAT = kindOf('no-retreat')
const APPREHEND = kindOf('take-skip')
const SHIELD = kindOf('shield')
const PICKPOCKET = kindOf('take-chosen')
const BURGLE = kindOf('take-random')
const CITY_TAX = kindOf('collect')
const EXPLODE = kindOf('explode')
const LOOT = kindOf('loot')
const SCAVENGE = CARD_DEFS.find((d) => d.effect.type === 'draw-discard' && !d.effect.dropHand)!.kind
const RAISE = CARD_DEFS.find((d) => d.effect.type === 'draw-discard' && d.effect.dropHand)!.kind
const RUSH = CARD_DEFS.find((d) => d.mayPlay)!.kind
const BURGLE_COUNT = (CARD_DEFS.find((d) => d.kind === BURGLE)!.effect as { count: number }).count

let nextCard = 0
function cards(kind: string, n = 1): Card[] {
  return Array.from({ length: n }, () => ({ id: `t${++nextCard}`, kind }))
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

function play(seat: string, cardId: string, target?: string, withId?: string): PlayAction {
  return {
    type: 'play',
    seat,
    cardId,
    ...(target === undefined ? {} : { target }),
    ...(withId === undefined ? {} : { with: withId }),
  }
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

function counter(seat: string, cardId: string) {
  return { type: 'counter' as const, seat, cardId }
}

function alibi(seat: string, cardId: string) {
  return { type: 'alibi' as const, seat, cardId }
}

function close(state: GameState): GameState {
  if (state.phase.kind !== 'window') throw new Error(`Expected a window, got ${state.phase.kind}`)
  return pickLeftmost(advance(state, state.phase.deadline), state.phase.deadline)
}

function choiceOf(state: GameState): Extract<Phase, { kind: 'choice' }> {
  if (state.phase.kind !== 'choice') throw new Error(`Expected a choice, got ${state.phase.kind}`)
  return state.phase
}

function since(before: GameState, after: GameState): LogEntry[] {
  return after.log.slice(before.log.length)
}

const at = (id: string, kind = BURGLE): Card => ({ id, kind })

describe('windowOutcome', () => {
  const played = { seat: 'a', card: at('x'), target: 'b' }
  const decoy = (seat: string) => ({ seat, card: at(`d${seat}`, DECOY) })
  const turn = (seat: string) => ({ seat, card: at(`r${seat}`, COUNTER) })

  test('Decoy Traps alone keep the old rule: an odd count cancels', () => {
    expect(windowOutcome(played, [])).toEqual({
      stands: true,
      player: 'a',
      target: 'b',
      turned: false,
    })
    expect(windowOutcome(played, [decoy('c')]).stands).toBe(false)
    expect(windowOutcome(played, [decoy('c'), decoy('a')]).stands).toBe(true)
    expect(windowOutcome(played, [decoy('c'), decoy('a'), decoy('b')]).stands).toBe(false)
  })

  test('a Counterattack turns the card on its player, and a second turns it back', () => {
    expect(windowOutcome(played, [turn('b')])).toMatchObject({
      stands: true,
      player: 'b',
      target: 'a',
      turned: true,
    })
    expect(windowOutcome(played, [turn('b'), turn('a')])).toMatchObject({
      stands: true,
      player: 'a',
      target: 'b',
      turned: true,
    })
  })

  test('a Decoy Trap cancels the Counterattack just before it, and another brings it back', () => {
    expect(windowOutcome(played, [turn('b'), decoy('a')])).toMatchObject({
      stands: true,
      player: 'a',
      target: 'b',
      turned: false,
    })
    expect(windowOutcome(played, [turn('b'), decoy('a'), decoy('b')])).toMatchObject({
      stands: true,
      player: 'b',
      target: 'a',
      turned: true,
    })
    expect(windowOutcome(played, [turn('b'), turn('a'), decoy('c')])).toMatchObject({
      player: 'b',
      target: 'a',
    })
  })

  test('a Counterattack after a cancelled cancel turns the card', () => {
    expect(windowOutcome(played, [decoy('c'), decoy('b'), turn('b')])).toMatchObject({
      stands: true,
      player: 'b',
      target: 'a',
    })
  })

  test('a card this build does not know answers nothing', () => {
    expect(windowOutcome(played, [{ seat: 'c', card: at('z', 'not-a-card') }]).stands).toBe(true)
  })
})

describe('Counterattack', () => {
  function burgled(extra: Card[] = []) {
    const mine = [...cards(BURGLE, 2), ...cards(SHIELD, 2)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 3), ...extra]
    const thirds = [...cards(COUNTER), ...cards(DECOY, 2), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, thirds], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    return { mine, theirs, thirds, state, opened }
  }

  test('turns a steal back: the target takes from the player', () => {
    const { theirs, opened } = burgled()
    const countered = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 2))
    expect(countered.phase).toMatchObject({ kind: 'window', deadline: T0 + 2 + windowMs })
    expect(countered.discard.at(-1)).toEqual(theirs[0])
    expect(countered.log.at(-1)).toEqual({
      at: T0 + 2,
      type: 'counter',
      seat: 'p1',
      card: theirs[0],
    })
    const after = close(countered)
    expect(since(countered, after)[0]).toEqual({
      at: T0 + 2 + windowMs,
      type: 'turned',
      seat: 'p1',
      target: 'p0',
      card: opened.discard.at(-1),
    })
    expect(after.seats[0].hand).toHaveLength(3 - BURGLE_COUNT)
    expect(after.seats[1].hand).toHaveLength(3 + BURGLE_COUNT)
    expect(after.turn.seat).toBe(1)
  })

  test('only a seat the card hits may play one, and only a Counterattack', () => {
    const { theirs, thirds, opened } = burgled()
    expect(errorOf(applyAction(opened, counter('p2', thirds[0].id), T0))).toBe('not-targeted')
    expect(errorOf(applyAction(opened, counter('p1', theirs[1].id), T0))).toBe('not-a-counter-card')
    expect(errorOf(applyAction(opened, counter('p1', thirds[0].id), T0))).toBe('card-not-in-hand')
    expect(errorOf(applyAction(opened, counter('p9', theirs[0].id), T0))).toBe('unknown-seat')
    const closed = close(opened)
    expect(errorOf(applyAction(closed, counter('p1', theirs[0].id), closed.log.at(-1)!.at))).toBe(
      'wrong-phase',
    )
    const out = patch(opened, { p1: { out: true } })
    expect(errorOf(applyAction(out, counter('p1', theirs[0].id), T0))).toBe('seat-out')
  })

  test('a cancelled card can not be turned, and once turned only its new target may answer', () => {
    const { theirs, thirds, opened } = burgled([...cards(COUNTER)])
    const cancelled = ok(applyAction(opened, alibi('p2', thirds[1].id), T0 + 1))
    expect(errorOf(applyAction(cancelled, counter('p1', theirs[0].id), T0 + 1))).toBe(
      'not-targeted',
    )
    const turned = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    expect(errorOf(applyAction(turned, counter('p1', theirs.at(-1)!.id), T0 + 1))).toBe(
      'not-targeted',
    )
    expect(errorOf(applyAction(turned, counter('p2', thirds[0].id), T0 + 1))).toBe('not-targeted')
    expect(
      canCounterAmong(turned.seats, choiceless(turned).played, choiceless(turned).alibis, 'p0'),
    ).toBe(true)
  })

  test('the original player may turn it back again', () => {
    const { theirs } = burgled()
    const ready = table(
      [[...cards(BURGLE), ...cards(COUNTER), ...cards(SHIELD, 2)], theirs, cards(SHIELD, 3)],
      0,
      [],
    )
    const opened = ok(applyAction(ready, play('p0', hand(ready, 0)[0], 'p1'), T0))
    const once = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    const twice = ok(applyAction(once, counter('p0', hand(once, 0)[0]), T0 + 2))
    const after = close(twice)
    expect(since(twice, after)[0]).toMatchObject({ type: 'turned', seat: 'p0', target: 'p1' })
    expect(after.seats[0].hand).toHaveLength(2 + BURGLE_COUNT)
    expect(after.seats[1].hand).toHaveLength(3 - BURGLE_COUNT)
  })

  test('a Decoy Trap cancels the Counterattack, and the card hits its first target', () => {
    const { theirs, thirds, opened } = burgled()
    let s = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    s = ok(applyAction(s, alibi('p2', thirds[1].id), T0 + 2))
    const after = close(s)
    expect(since(s, after).some((e) => e.type === 'turned' || e.type === 'cancelled')).toBe(false)
    expect(after.seats[0].hand).toHaveLength(3 + BURGLE_COUNT)
    expect(after.seats[1].hand).toHaveLength(3 - BURGLE_COUNT)
  })

  test('a Decoy Trap on that Decoy Trap brings the Counterattack back', () => {
    const { theirs, thirds, opened } = burgled([...cards(DECOY)])
    let s = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    s = ok(applyAction(s, alibi('p2', thirds[1].id), T0 + 2))
    s = ok(applyAction(s, alibi('p1', theirs.at(-1)!.id), T0 + 3))
    const after = close(s)
    expect(since(s, after)[0]).toMatchObject({ type: 'turned', seat: 'p1', target: 'p0' })
    expect(after.seats[1].hand).toHaveLength(3 + BURGLE_COUNT)
  })

  test('turned City Tax: only its player gives, one card of their choice, to the Counterattacker', () => {
    const mine = [...cards(CITY_TAX), ...cards(SHIELD, 3)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, cards(SHIELD, 3), cards(SHIELD, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[0].id), T0))
    expect(canCounterAmong(opened.seats, choiceless(opened).played, [], 'p2')).toBe(true)
    expect(canCounterAmong(opened.seats, choiceless(opened).played, [], 'p0')).toBe(false)
    const countered = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    const asked = close(countered)
    expect(choiceOf(asked)).toMatchObject({
      strike: { player: 'p1', target: 'p0', turned: true },
      choices: [{ kind: 'cards', seat: 'p0', pickFrom: 'own-hand', count: 1 }],
    })
    const after = ok(
      applyAction(asked, { type: 'choose', seat: 'p0', cardIds: [mine[2].id] }, T0 + 9),
    )
    expect(hand(after, 0)).toEqual([mine[1].id, mine[3].id])
    expect(hand(after, 1)).toEqual([theirs[1].id, theirs[2].id, mine[2].id])
    expect(after.seats[2].hand).toHaveLength(3)
    expect(after.seats[3].hand).toHaveLength(3)
  })

  // A swap, and a card its player discards for too, also take from the Counterattacker's own hand;
  // deprecated.test.ts covers them.
  const OWN_HAND_EFFECTS: Effect['type'][] = ['swap', 'all-discard']
  test.each(
    CARD_DEFS.filter((d) => d.targeting === 'player' || d.targeting === 'everyone-else')
      .filter((d) => !OWN_HAND_EFFECTS.includes(d.effect.type))
      .map((d) => d.kind),
  )('a Counterattack on %s spares everyone else and hits only its player', (kind) => {
    const mine = [...cards(kind), ...cards(BURGLE, 6)]
    const theirs = [...cards(COUNTER), ...cards(BURGLE, 4)]
    const others = [
      [...cards(COUNTER), ...cards(BURGLE, 4)],
      [...cards(COUNTER), ...cards(BURGLE, 4)],
    ]
    const state = table([mine, theirs, ...others], 0, [])
    const target = cardDef(kind).targeting === 'player' ? 'p1' : undefined
    // A second player, hit until the Counterattack turns the card.
    const second = cardDef(kind).secondTarget ? { secondTarget: 'p2' } : {}
    const opened = ok(applyAction(state, { ...play('p0', mine[0].id, target), ...second }, T0))
    const countered = ok(applyAction(opened, counter('p1', theirs[0].id), T0 + 1))
    for (const [i, seat] of ['p2', 'p3'].entries()) {
      const tried = applyAction(countered, counter(seat, others[i][0].id), T0 + 2)
      expect(errorOf(tried)).toBe('not-targeted')
    }
    let after = close(countered)
    while (after.phase.kind === 'choice') after = advance(after, after.phase.deadline)
    expect(since(countered, after)[0]).toMatchObject({ type: 'turned', seat: 'p1', target: 'p0' })
    expect(hand(after, 2)).toEqual(others[0].map((c) => c.id))
    expect(hand(after, 3)).toEqual(others[1].map((c) => c.id))
    expect(after.seats.slice(1).every((s) => !s.skipNext)).toBe(true)
    expect(hand(after, 1)).toEqual(expect.arrayContaining(theirs.slice(1).map((c) => c.id)))
    const hit = after.seats[0].hand.length < mine.length - 1 || after.seats[0].skipNext
    expect(hit).toBe(true)
  })

  test('a group card sent back by its player hits only the first Counterattacker', () => {
    const mine = [...cards(CITY_TAX), ...cards(COUNTER), ...cards(BURGLE, 3)]
    const theirs = [...cards(COUNTER), ...cards(BURGLE, 3)]
    const others = [cards(BURGLE, 3), cards(BURGLE, 3)]
    const state = table([mine, theirs, ...others], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
    s = ok(applyAction(s, counter('p0', mine[1].id), T0 + 2))
    const asked = close(s)
    expect(choiceOf(asked)).toMatchObject({
      strike: { player: 'p0', target: 'p1', turned: true },
      choices: [{ kind: 'cards', seat: 'p1', pickFrom: 'own-hand', count: 1 }],
    })
    const after = advance(asked, choiceOf(asked).deadline)
    expect(after.seats.map((x) => x.hand.length)).toEqual([4, 2, 3, 3])
  })

  test('turned Corpse Explosion takes a card from its player only', () => {
    const mine = [...cards(EXPLODE), ...cards(SHIELD, 2)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, cards(SHIELD, 1)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
    const after = close(s)
    expect(after.seats.map((x) => x.hand.length)).toEqual([1, 2, 1])
  })

  test('the Counterattacker makes the choices: Pickpocket picks and Looting Spree rarity', () => {
    for (const kind of [PICKPOCKET, LOOT]) {
      const mine = [...cards(kind), ...cards(SHIELD, 3)]
      const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
      const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
      let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
      s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
      const closes = s.phase.kind === 'window' ? s.phase.deadline : NaN
      const asked = close(s)
      const choice = choiceOf(asked).choices[0]
      expect(choice.seat).toBe('p1')
      expect(choiceOf(asked).deadline).toBe(
        closes + (kind === PICKPOCKET ? faceUpChoiceMs : choiceMs),
      )
      if (choice.kind === 'cards') expect(choice.pickFrom).toEqual({ seat: 'p0' })
      const view = viewFor(asked, 'p1')
      expect(view.phase).toMatchObject({ strike: { seat: 'p1', target: 'p0' } })
      if (view.phase.kind === 'choice') expect(view.phase.mine).toMatchObject({ from: 'p0' })
      expect(viewFor(asked, 'p0').phase).not.toHaveProperty('mine')
    }
  })

  test('a shield on the original player blocks the turned card, which still misses its target', () => {
    const { theirs, opened } = burgled()
    const back = cards(COUNTER)
    const shielded = patch(opened, {
      p0: { shielded: true, hand: [...opened.seats[0].hand, ...back] },
    })
    const s = ok(applyAction(shielded, counter('p1', theirs[0].id), T0 + 1))
    const after = close(s)
    expect(after.seats[0].hand).toHaveLength(4)
    expect(after.seats[1].hand).toHaveLength(3)
    expect(errorOf(applyAction(s, counter('p0', back[0].id), T0 + 2))).toBe('not-targeted')
  })

  test('a turned Adrenaline Rush gives nobody an extra play', () => {
    const mine = [...cards(RUSH), ...cards(SHIELD, 3)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
    const after = close(s)
    expect(after.turn.seat).toBe(1)
    expect(after.seats[0].hand).toHaveLength(2)
  })

  test('a turned Apprehend skips its player', () => {
    const mine = [...cards(APPREHEND), ...cards(SHIELD, 3)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
    const after = close(s)
    expect(after.seats[0].skipNext).toBe(true)
    expect(after.seats[1].skipNext).toBe(false)
  })

  test('cards that hit nobody can not be turned', () => {
    const mine = [...cards(SHIELD), ...cards(SHIELD, 3)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    const s = ok(applyAction(state, play('p0', mine[0].id), T0))
    expect(errorOf(applyAction(s, counter('p1', theirs[0].id), T0 + 1))).toBe('not-targeted')
  })

  test('played as the turn card it does nothing', () => {
    const mine = [...cards(COUNTER), ...cards(SHIELD)]
    const state = table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.turn.seat).toBe(1)
  })

  test('an away seat holding one never plays it', () => {
    const { opened } = burgled()
    const away = patch(opened, { p1: { away: true } })
    const after = close(away)
    expect(after.log.some((e) => e.type === 'counter')).toBe(false)
    expect(after.seats[1].hand).toHaveLength(4 - BURGLE_COUNT)
  })
})

function choiceless(state: GameState) {
  if (state.phase.kind !== 'window') throw new Error('Expected a window')
  return state.phase
}

describe('Dual Wield', () => {
  test('runs the card twice at the same target, as one play with one window', () => {
    const mine = [...cards(WIELD), ...cards(BURGLE), ...cards(SHIELD)]
    const theirs = cards(SHIELD, 6)
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    const opened = ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0))
    expect(opened.discard).toEqual([mine[0], mine[1]])
    expect(hand(opened, 0)).toEqual([mine[2].id])
    expect(opened.log.at(-1)).toEqual({
      at: T0,
      type: 'play',
      seat: 'p0',
      card: mine[1],
      target: 'p1',
      with: mine[0],
    })
    const after = close(opened)
    const took = since(opened, after).filter((e) => e.type === 'took')
    expect(took).toHaveLength(2)
    expect(took.every((e) => e.type === 'took' && e.from === 'p1')).toBe(true)
    expect(after.seats[1].hand).toHaveLength(6 - 2 * BURGLE_COUNT)
    expect(after.turn.seat).toBe(1)
  })

  test('refuses a partner that is not a Dual Wield, the same card twice, or a missing card', () => {
    const mine = [...cards(WIELD), ...cards(BURGLE), ...cards(SHIELD)]
    const state = table([mine, cards(SHIELD, 3), cards(SHIELD, 3)], 0, [])
    expect(errorOf(applyAction(state, play('p0', mine[1].id, 'p1', mine[2].id), T0))).toBe(
      'not-a-double-card',
    )
    expect(errorOf(applyAction(state, play('p0', mine[0].id, undefined, mine[0].id), T0))).toBe(
      'duplicate-card',
    )
    expect(errorOf(applyAction(state, play('p0', mine[1].id, 'p1', 'nope'), T0))).toBe(
      'card-not-in-hand',
    )
    expect(errorOf(applyAction(state, play('p0', mine[1].id, undefined, mine[0].id), T0))).toBe(
      'target-required',
    )
    expect(errorOf(applyAction(state, play('p0', mine[2].id, 'p1', mine[0].id), T0))).toBe(
      'no-target-allowed',
    )
  })

  test('one Decoy Trap cancels both cards', () => {
    const mine = [...cards(WIELD), ...cards(BURGLE), ...cards(SHIELD)]
    const theirs = [...cards(DECOY), ...cards(SHIELD, 3)]
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0))
    s = ok(applyAction(s, alibi('p1', theirs[0].id), T0 + 1))
    const after = close(s)
    expect(since(s, after)[0]).toMatchObject({ type: 'cancelled', card: mine[1] })
    expect(after.seats[1].hand).toHaveLength(3)
    expect(after.discard).toEqual([mine[0], mine[1], theirs[0]])
  })

  test('a Counterattack turns both strikes', () => {
    const mine = [...cards(WIELD), ...cards(BURGLE), ...cards(SHIELD, 6)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD)]
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0))
    s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
    const after = close(s)
    expect(after.seats[0].hand).toHaveLength(6 - 2 * BURGLE_COUNT)
    expect(after.seats[1].hand).toHaveLength(1 + 2 * BURGLE_COUNT)
  })

  test('a choice card asks twice, keeping the target', () => {
    const mine = [...cards(WIELD), ...cards(PICKPOCKET), ...cards(SHIELD)]
    const theirs = cards(SHIELD, 4)
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    const first = close(ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0)))
    expect(choiceOf(first)).toMatchObject({ repeats: 1, strike: { target: 'p1' } })
    const pick = (s: GameState) => ({
      type: 'choose' as const,
      seat: 'p0',
      cardIds: [hand(s, 1)[0]],
    })
    const second = ok(applyAction(first, pick(first), T0 + windowMs + 1))
    expect(choiceOf(second)).toMatchObject({ repeats: 0, strike: { target: 'p1' } })
    expect(second.phase.kind === 'choice' && second.phase.deadline).toBe(
      T0 + windowMs + 1 + faceUpChoiceMs,
    )
    const after = ok(applyAction(second, pick(second), T0 + windowMs + 2))
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.seats[0].hand).toHaveLength(3)
    expect(after.turn.seat).toBe(1)
  })

  test('the second strike picks a random legal target when the first one is no longer legal', () => {
    const mine = [...cards(WIELD), ...cards(PICKPOCKET), ...cards(SHIELD)]
    const state = table([mine, cards(SHIELD, 4), cards(SHIELD, 4)], 0, [])
    const first = close(ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0)))
    const blocked = patch(first, { p1: { shielded: true } })
    const cardIds = [hand(blocked, 1)[0]]
    const second = ok(applyAction(blocked, { type: 'choose', seat: 'p0', cardIds }, T0 + 9))
    expect(choiceOf(second).strike).toEqual({ player: 'p0', target: 'p2', turned: false })
  })

  test('with City Tax, every other player gives twice', () => {
    const mine = [...cards(WIELD), ...cards(CITY_TAX)]
    const state = table([mine, cards(SHIELD, 1), cards(SHIELD, 1)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[1].id, undefined, mine[0].id), T0)))
    expect(after.seats.map((s) => s.hand.length)).toEqual([2, 0, 0])
  })

  test('with City Tax, a giver whose first pick ran out is not waited on for the second', () => {
    const mine = [...cards(WIELD), ...cards(CITY_TAX)]
    const state = table([mine, cards(SHIELD, 3), cards(SHIELD, 3)], 0, [])
    const first = close(ok(applyAction(state, play('p0', mine[1].id, undefined, mine[0].id), T0)))
    const missedAt = T0 + windowMs + ownChoiceMs
    expect(choiceOf(first)).toMatchObject({ repeats: 1, deadline: missedAt })
    const second = advance(first, missedAt)
    expect(second.seats.map((s) => s.away)).toEqual([false, true, true])
    expect(choiceOf(second)).toMatchObject({ repeats: 0, deadline: missedAt + botDelayMs })
  })

  test('with Adrenaline Rush, two extra plays', () => {
    const mine = [...cards(WIELD), ...cards(RUSH), ...cards(SHIELD, 3)]
    const state = table([mine, cards(SHIELD, 4), cards(SHIELD, 4)], 0, [])
    let s = close(ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0)))
    expect(s.phase).toMatchObject({ kind: 'play', optional: true })
    expect(s.turn.bonusPlays).toBe(1)
    s = close(ok(applyAction(s, play('p0', mine[2].id), T0 + windowMs)))
    expect(s.phase).toMatchObject({ kind: 'play', optional: true })
    expect(s.turn.seat).toBe(0)
  })

  test('refuses a Decoy Trap, a Counterattack or another Dual Wield as its partner', () => {
    for (const kind of [DECOY, COUNTER, WIELD]) {
      const mine = [...cards(WIELD), ...cards(kind), ...cards(SHIELD)]
      const state = table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0, [])
      const tried = applyAction(state, play('p0', mine[1].id, undefined, mine[0].id), T0)
      expect(errorOf(tried)).toBe('bad-partner')
      expect(ok(applyAction(state, play('p0', mine[1].id), T0)).phase.kind).toBe('window')
    }
  })

  test('alone, or picked when time runs out, it does nothing', () => {
    const mine = [...cards(WIELD), ...cards(SHIELD)]
    const state = table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.turn.seat).toBe(1)

    const only = table([cards(WIELD), cards(SHIELD, 2), cards(SHIELD, 2)], 0, [])
    const timed = advance(only, T0 + turnMs + windowMs)
    expect(timed.log.find((e) => e.type === 'play')).toMatchObject({ auto: true })
    expect(timed.log.find((e) => e.type === 'play')).not.toHaveProperty('with')
    expect(timed.seats.slice(1).map((x) => x.hand.length)).toEqual([2, 2])
  })

  test('with Apprehend: steals twice, skips once', () => {
    const mine = [...cards(WIELD), ...cards(APPREHEND)]
    const state = table([mine, cards(SHIELD, 4), cards(SHIELD, 4)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0)))
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.log.filter((e) => e.type === 'marked')).toHaveLength(1)
    expect(after.log.filter((e) => e.type === 'skipped')).toEqual([
      { at: T0 + windowMs, type: 'skipped', seat: 'p1' },
    ])
    expect(after.turn.seat).toBe(2)
  })

  test('with Tactical Planning: three turns in a row next rotation', () => {
    const mine = [...cards(WIELD), ...cards(PLANNING), ...cards(SHIELD, 4)]
    const state = table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0)
    let s = close(ok(applyAction(state, play('p0', mine[1].id, undefined, mine[0].id), T0)))
    expect(s.turn.seat).toBe(1)
    expect(s.seats[0]).toMatchObject({ plannedTurns: 2, extraTurns: 0 })
    s = close(ok(applyAction(s, play('p1', hand(s, 1)[0]), T0 + windowMs)))
    s = close(ok(applyAction(s, play('p2', hand(s, 2)[0]), T0 + 2 * windowMs)))
    expect(turnsIn(s).slice(-3)).toEqual([['p1'], ['p2'], ['p0']])
    for (let k = 0; k < 3; k++) {
      expect(s.turn.seat).toBe(0)
      s = close(ok(applyAction(s, play('p0', hand(s, 0)[0]), T0 + (3 + k) * windowMs)))
    }
    expect(s.turn.seat).toBe(1)
    expect(turnsIn(s).slice(-4)).toEqual([['p0'], ['p0', true], ['p0', true], ['p1']])
  })
})

function turnsIn(state: GameState): [string, true?][] {
  return state.log.flatMap((e): [string, true?][] =>
    e.type === 'turn' ? [e.extra ? [e.seat, true] : [e.seat]] : [],
  )
}

describe('Tactical Planning', () => {
  test('no turn now: the next rotation gives two turns in a row, each with its own draw', () => {
    const mine = [...cards(PLANNING), ...cards(SHIELD, 2), ...cards(PLANNING)]
    const pile = cards(SHIELD, 6)
    const state = table([mine, cards(SHIELD, 3), cards(SHIELD, 3)], 0, pile)
    let s = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(since(state, s).slice(1)).toEqual([
      { at: T0 + windowMs, type: 'marked', seat: 'p0', mark: 'extra-turn' },
      { at: T0 + windowMs, type: 'turn', seat: 'p1', drew: true },
    ])
    expect(s.seats[0]).toMatchObject({ plannedTurns: 1, extraTurns: 0 })
    expect(viewFor(s, 'p2').seats[0].extraTurns).toBe(1)

    s = close(ok(applyAction(s, play('p1', hand(s, 1)[0]), T0 + windowMs)))
    const before = s
    s = close(ok(applyAction(s, play('p2', hand(s, 2)[0]), T0 + 2 * windowMs)))
    let at = T0 + 3 * windowMs
    expect(since(before, s).at(-1)).toEqual({ at, type: 'turn', seat: 'p0', drew: true })
    expect(s.seats[0]).toMatchObject({ plannedTurns: 0, extraTurns: 1 })
    expect(viewFor(s, 'p2').seats[0].extraTurns).toBe(1)
    expect(s.phase).toEqual({ kind: 'play', deadline: at + turnMs })

    s = close(ok(applyAction(s, play('p0', mine[1].id), at)))
    at += windowMs
    expect(s.log.at(-1)).toEqual({ at, type: 'turn', seat: 'p0', drew: true, extra: true })
    expect(viewFor(s, 'p2').log.at(-1)).toEqual(s.log.at(-1))
    expect(s.seats[0].extraTurns).toBe(0)
    expect(s.phase).toEqual({ kind: 'play', deadline: at + turnMs })
    expect(hand(s, 0)).toEqual([mine[2].id, mine[3].id, pile[2].id, pile[3].id])

    // Planned during one of those turns, it waits for the rotation after.
    s = close(ok(applyAction(s, play('p0', mine[3].id), at)))
    expect(s.turn.seat).toBe(1)
    expect(s.seats[0]).toMatchObject({ plannedTurns: 1, extraTurns: 0 })
  })

  test('two in one turn stack: three turns in a row next rotation', () => {
    const mine = [...cards(PLANNING, 2), ...cards(SHIELD, 3)]
    const state: GameState = {
      ...table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0),
      turn: { seat: 0, bonusPlays: 1 },
    }
    let s = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    s = close(ok(applyAction(s, play('p0', mine[1].id), T0 + windowMs)))
    expect(s.turn.seat).toBe(1)
    expect(s.seats[0].plannedTurns).toBe(2)
    s = close(ok(applyAction(s, play('p1', hand(s, 1)[0]), T0 + 2 * windowMs)))
    s = close(ok(applyAction(s, play('p2', hand(s, 2)[0]), T0 + 3 * windowMs)))
    for (let k = 0; k < 3; k++) {
      expect(s.turn.seat).toBe(0)
      s = close(ok(applyAction(s, play('p0', hand(s, 0)[0]), T0 + (4 + k) * windowMs)))
    }
    expect(s.turn.seat).toBe(1)
    expect(turnsIn(s).slice(-4)).toEqual([['p0'], ['p0', true], ['p0', true], ['p1']])
  })

  test('Apprehended before those turns, the player loses one and still gets the other', () => {
    const mine = [...cards(PLANNING), ...cards(SHIELD, 3)]
    const theirs = [...cards(APPREHEND), ...cards(SHIELD)]
    const pile = cards(SHIELD, 6)
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, pile)
    let s = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    s = close(ok(applyAction(s, play('p1', theirs[0].id, 'p0'), T0 + windowMs)))
    expect(s.seats[0]).toMatchObject({ skipNext: true, plannedTurns: 1 })
    const before = s
    s = close(ok(applyAction(s, play('p2', hand(s, 2)[0]), T0 + 2 * windowMs)))
    const at = T0 + 3 * windowMs
    expect(since(before, s).slice(1)).toEqual([
      { at, type: 'skipped', seat: 'p0' },
      { at, type: 'turn', seat: 'p0', drew: true, extra: true },
    ])
    expect(s.seats[0]).toMatchObject({ skipNext: false, plannedTurns: 0, extraTurns: 0 })
    expect(s.phase).toEqual({ kind: 'play', deadline: at + turnMs })
    s = close(ok(applyAction(s, play('p0', hand(s, 0)[0]), at)))
    expect(s.turn.seat).toBe(1)
  })

  test('played as the last card, the player goes out and takes no planned turn', () => {
    const mine = cards(PLANNING)
    const state = table([mine, cards(SHIELD, 3), cards(SHIELD, 3)], 0, [])
    let s = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(s.seats[0].out).toBe(true)
    expect(viewFor(s, 'p1').seats[0].extraTurns).toBe(0)
    s = close(ok(applyAction(s, play('p1', hand(s, 1)[0]), T0 + windowMs)))
    s = close(ok(applyAction(s, play('p2', hand(s, 2)[0]), T0 + 2 * windowMs)))
    expect(s.turn.seat).toBe(1)
  })

  test('cancelled, it plans no turn', () => {
    const mine = [...cards(PLANNING), ...cards(SHIELD)]
    const theirs = [...cards(DECOY), ...cards(SHIELD)]
    const state = table([mine, theirs, cards(SHIELD, 2)], 0)
    const s = ok(applyAction(state, play('p0', mine[0].id), T0))
    const after = close(ok(applyAction(s, alibi('p1', theirs[0].id), T0 + 1)))
    expect(after.turn.seat).toBe(1)
    expect(after.seats[0]).toMatchObject({ plannedTurns: 0, extraTurns: 0 })
  })
})

describe('Apprehend', () => {
  test('steals one card and skips the target’s next turn, draw included', () => {
    const mine = [...cards(APPREHEND), ...cards(SHIELD)]
    const theirs = cards(SHIELD, 3)
    const pile = cards(SHIELD, 3)
    const state = table([mine, theirs, cards(SHIELD, 2)], 0, pile)
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    const end = T0 + windowMs
    expect(since(state, after).slice(1)).toEqual([
      expect.objectContaining({ type: 'took', seat: 'p0', from: 'p1', count: 1 }),
      { at: end, type: 'marked', seat: 'p1', mark: 'skip' },
      { at: end, type: 'skipped', seat: 'p1' },
      { at: end, type: 'turn', seat: 'p2', drew: true },
    ])
    expect(after.seats[1].hand).toHaveLength(2)
    expect(after.seats[1].skipNext).toBe(false)
    expect(after.drawPile).toEqual(pile.slice(1))
    expect(after.turn.seat).toBe(2)
  })

  test('a seat already skipping gets no second skip', () => {
    const mine = [...cards(APPREHEND), ...cards(SHIELD)]
    const state = patch(table([mine, cards(SHIELD, 3), cards(SHIELD, 2)], 0, []), {
      p1: { skipNext: true },
    })
    const s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    const after = close(s)
    expect(after.log.some((e) => e.type === 'marked')).toBe(false)
    expect(after.log.filter((e) => e.type === 'skipped')).toHaveLength(1)
  })

  test('a skip clears the shield and uses up an extra turn waiting for it', () => {
    const state = patch(table([cards(SHIELD, 2), cards(SHIELD, 2), cards(SHIELD, 2)], 0, []), {
      p0: { extraTurns: 1, skipNext: true },
      p1: { shielded: true, skipNext: true },
    })
    const after = close(ok(applyAction(state, play('p0', hand(state, 0)[0]), T0)))
    expect(since(state, after).filter((e) => e.type === 'skipped' || e.type === 'turn')).toEqual([
      { at: T0 + windowMs, type: 'skipped', seat: 'p0' },
      { at: T0 + windowMs, type: 'skipped', seat: 'p1' },
      { at: T0 + windowMs, type: 'turn', seat: 'p2', drew: false },
    ])
    expect(after.seats[0].extraTurns).toBe(0)
    expect(after.seats[1].shielded).toBe(false)
  })

  test('with every other seat skipping, the turn comes back round', () => {
    const state = patch(table([cards(SHIELD, 2), cards(SHIELD, 2), cards(SHIELD, 2)], 0, []), {
      p1: { skipNext: true },
      p2: { skipNext: true },
    })
    const after = close(ok(applyAction(state, play('p0', hand(state, 0)[0]), T0)))
    expect(after.turn.seat).toBe(0)
    expect(after.seats.map((s) => s.skipNext)).toEqual([false, false, false])
  })

  test('a skip on a seat that goes out does nothing', () => {
    const mine = [...cards(APPREHEND), ...cards(SHIELD)]
    const state = table([mine, cards(SHIELD, 1), cards(SHIELD, 2)], 0, [])
    const after = close(ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0)))
    expect(after.seats[1].out).toBe(true)
    expect(after.log.some((e) => e.type === 'skipped')).toBe(false)
    expect(after.turn.seat).toBe(2)
  })
})

describe('No Retreat', () => {
  function retreated(pile: Card[] = cards(SHIELD, 4)) {
    const mine = [...cards(RETREAT), ...cards(SHIELD, 4)]
    const state = table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0, pile)
    const after = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    return { mine, state, after }
  }

  test("counts as the turn's first play, and the second may be played or skipped", () => {
    const { after } = retreated()
    expect(after.seats[0]).toMatchObject({ noDraw: true, turnPlays: 2 })
    expect(after.log.at(-1)).toEqual({
      at: T0 + windowMs,
      type: 'marked',
      seat: 'p0',
      mark: 'no-retreat',
    })
    expect(after.turn).toEqual({ seat: 0, bonusPlays: 0 })
    expect(after.phase).toEqual({ kind: 'play', deadline: T0 + windowMs + turnMs, optional: true })
    const ended = ok(applyAction(after, { type: 'endTurn', seat: 'p0' }, T0 + windowMs + 5))
    expect(since(after, ended)[0]).toEqual({ at: T0 + windowMs + 5, type: 'pass', seat: 'p0' })
    expect(ended.turn.seat).toBe(1)
  })

  test('later turns start with no draw, one play due and a second one optional', () => {
    const { mine, after } = retreated()
    let s = close(ok(applyAction(after, play('p0', mine[1].id), T0 + windowMs)))
    s = close(ok(applyAction(s, play('p1', hand(s, 1)[0]), T0 + 2 * windowMs)))
    s = close(ok(applyAction(s, play('p2', hand(s, 2)[0]), T0 + 3 * windowMs)))
    expect(s.turn).toEqual({ seat: 0, bonusPlays: 1 })
    expect(s.phase).not.toHaveProperty('optional')
    expect(errorOf(applyAction(s, { type: 'endTurn', seat: 'p0' }, T0 + 3 * windowMs))).toBe(
      'must-play',
    )
    expect(s.log.at(-1)).toMatchObject({ type: 'turn', seat: 'p0', drew: false })
    expect(hand(s, 0)).toEqual([mine[2].id, mine[3].id, mine[4].id])
    s = close(ok(applyAction(s, play('p0', mine[2].id), T0 + 4 * windowMs)))
    expect(s.phase).toMatchObject({ kind: 'play', optional: true })
    expect(s.turn).toEqual({ seat: 0, bonusPlays: 0 })
    s = close(ok(applyAction(s, play('p0', mine[3].id), T0 + 5 * windowMs)))
    expect(s.turn.seat).toBe(1)
  })

  test('a second play left to run out ends the turn, playing nothing and marking nobody away', () => {
    const { after } = retreated()
    const timed = advance(after, T0 + windowMs + turnMs)
    expect(since(after, timed)[0]).toEqual({
      at: T0 + windowMs + turnMs,
      type: 'pass',
      seat: 'p0',
      auto: true,
    })
    expect(since(after, timed).some((e) => e.type === 'play')).toBe(false)
    expect(timed.seats[0].away).toBe(false)
    expect(timed.turn.seat).toBe(1)
  })

  test('an away seat plays its one card and ends its turn after the bot delay', () => {
    const mine = [...cards(RETREAT), ...cards(SHIELD, 4)]
    const state = patch(table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0), {
      p0: { away: true, noDraw: true, turnPlays: 2 },
    })
    const ready = { ...state, turn: { seat: 0, bonusPlays: 1 } }
    const timed = advance(ready, T0 + turnMs)
    const optional = advance(timed, T0 + turnMs + windowMs)
    expect(optional.phase).toEqual({
      kind: 'play',
      deadline: T0 + turnMs + windowMs + botDelayMs,
      optional: true,
    })
    const after = advance(optional, T0 + turnMs + windowMs + botDelayMs)
    expect(since(optional, after)[0]).toMatchObject({ type: 'pass', seat: 'p0', auto: true })
    expect(after.log.filter((e) => e.type === 'play')).toHaveLength(1)
  })

  test('a second No Retreat adds nothing', () => {
    const mine = [...cards(RETREAT, 2), ...cards(SHIELD, 2)]
    const state = patch(table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0), {
      p0: { noDraw: true, turnPlays: 2 },
    })
    const after = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(after.log.some((e) => e.type === 'marked')).toBe(false)
    expect(after.turn.seat).toBe(1)
  })

  test('Scavenge draws nothing for it', () => {
    const mine = [...cards(SCAVENGE), ...cards(SHIELD)]
    const discard = cards(SHIELD, 4)
    const state = {
      ...patch(table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0), {
        p0: { noDraw: true, turnPlays: 2 },
      }),
      turn: { seat: 0, bonusPlays: 1 },
      discard,
    }
    const after = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(hand(after, 0)).toEqual([mine[1].id])
    expect(after.discard).toEqual([...discard, mine[0]])
    expect(after.log.some((e) => e.type === 'drew')).toBe(false)
  })

  test('Raise Dead discards its hand and draws nothing, so it goes out', () => {
    const mine = [...cards(RAISE), ...cards(SHIELD, 2)]
    const state = {
      ...patch(table([mine, cards(SHIELD, 2), cards(SHIELD, 2)], 0), {
        p0: { noDraw: true, turnPlays: 2 },
      }),
      discard: cards(SHIELD, 6),
    }
    const after = close(ok(applyAction(state, play('p0', mine[0].id), T0)))
    expect(hand(after, 0)).toEqual([])
    expect(after.seats[0].out).toBe(true)
    expect(after.log.some((e) => e.type === 'drew')).toBe(false)
  })

  test('cancelled, it changes nothing', () => {
    const mine = [...cards(RETREAT), ...cards(SHIELD)]
    const theirs = [...cards(DECOY), ...cards(SHIELD)]
    const state = table([mine, theirs, cards(SHIELD, 2)], 0)
    const s = ok(applyAction(state, play('p0', mine[0].id), T0))
    const after = close(ok(applyAction(s, alibi('p1', theirs[0].id), T0 + 1)))
    expect(after.seats[0]).toMatchObject({ noDraw: false, turnPlays: 1 })
    expect(after.turn.seat).toBe(1)
  })
})

describe('views of the new cards', () => {
  test('seats show skips, extra turns and No Retreat to everyone', () => {
    const state = patch(table([cards(SHIELD, 2), cards(SHIELD, 2), cards(SHIELD, 2)], 0), {
      p1: { skipNext: true },
      p2: { noDraw: true, turnPlays: 2, extraTurns: 1 },
    })
    for (const seat of ['p0', 'p1', null]) {
      expect(viewFor(state, seat).seats.slice(1)).toEqual([
        expect.objectContaining({ skipNext: true, extraTurns: 0, noDraw: false, turnPlays: 1 }),
        expect.objectContaining({ skipNext: false, extraTurns: 1, noDraw: true, turnPlays: 2 }),
      ])
    }
  })

  test('a window shows the Dual Wield and every Counterattack face up', () => {
    const mine = [...cards(WIELD), ...cards(BURGLE), ...cards(SHIELD)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD)]
    const state = table([mine, theirs, cards(SHIELD, 2)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[1].id, 'p1', mine[0].id), T0))
    s = ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1))
    const view = viewFor(s, 'p2')
    expect(view.phase).toEqual({
      kind: 'window',
      played: { seat: 'p0', card: mine[1], target: 'p1', with: mine[0] },
      alibis: [{ seat: 'p1', card: theirs[0] }],
      deadline: T0 + 1 + windowMs,
    })
    expect(view.log.slice(-2)).toEqual([
      { at: T0, type: 'play', seat: 'p0', card: mine[1], target: 'p1', with: mine[0] },
      { at: T0 + 1, type: 'counter', seat: 'p1', card: theirs[0] },
    ])
  })

  test('a turned Pickpocket shows the original player’s hand to the Counterattacker only', () => {
    const mine = [...cards(PICKPOCKET), ...cards(SHIELD, 3)]
    const theirs = [...cards(COUNTER), ...cards(SHIELD, 2)]
    const state = table([mine, theirs, cards(SHIELD, 3)], 0, [])
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = close(ok(applyAction(s, counter('p1', theirs[0].id), T0 + 1)))
    const secret = mine.slice(1).map((c) => c.id)
    const json = (seat: string | null) => JSON.stringify(viewFor(s, seat))
    for (const id of secret) {
      expect(json('p1')).toContain(`"${id}"`)
      expect(json('p2')).not.toContain(`"${id}"`)
      expect(json(null)).not.toContain(`"${id}"`)
    }
    expect(json('p2')).not.toContain('pickFrom')
    expect(viewFor(s, 'p2').log.filter((e) => e.type === 'turned')).toEqual([
      { at: T0 + 1 + windowMs, type: 'turned', seat: 'p1', target: 'p0', card: mine[0] },
    ])
  })
})

describe('whole games with the new cards', () => {
  test('games with only the new cards and a few others always finish', () => {
    const deck: DeckList = {
      [COUNTER]: 6,
      [WIELD]: 6,
      [PLANNING]: 6,
      [APPREHEND]: 6,
      [RETREAT]: 6,
      [BURGLE]: 6,
      [CITY_TAX]: 6,
      [DECOY]: 6,
      [SCAVENGE]: 4,
    }
    for (let seed = 0; seed < 10; seed++) {
      let s = newGame(['a', 'b', 'c', 'd'], [seed, 9, 9, 9], T0, deck)
      for (let i = 0; i < 3000 && s.phase.kind !== 'over'; i++) {
        s = advance(s, (s.phase as { deadline: number }).deadline)
      }
      expect(s.phase.kind).toBe('over')
    }
  })
})
