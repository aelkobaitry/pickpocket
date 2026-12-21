import { CARD_DEFS } from './cards'
import type { Effect } from './cards'
import type { Card, DeckList } from './deck'
import { advance, applyAction, newGame } from './engine'
import type {
  ActionResult,
  BlindChoice,
  ChooseSpotsAction,
  GameState,
  LogEntry,
  Phase,
  PlayAction,
  Seat,
} from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { viewFor } from './view'

// Face-down picks (T-48): the cards that take or discard "random" cards from another hand.
const T0 = 1_000_000
const SEED = [3, 1, 4, 1]
const { turnMs, windowMs, choiceMs, botDelayMs } = DEFAULT_GAME_CONFIG
const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 4]))

const defOf = (pick: (effect: Effect) => boolean) => CARD_DEFS.find((d) => pick(d.effect))!
const kindOf = (type: Effect['type']) => defOf((e) => e.type === type).kind
const BURGLE = kindOf('take-random')
const RUSH = CARD_DEFS.find((d) => d.mayPlay)!.kind
const APPREHEND = kindOf('take-skip')
const BURN = defOf((e) => e.type === 'discard-random' && !e.floor && !e.bigHand).kind
const PURIFY = defOf((e) => e.type === 'discard-random' && e.floor !== undefined).kind
const UPPERCUT = defOf((e) => e.type === 'discard-random' && e.bigHand !== undefined).kind
const ROUGH = kindOf('rough-up')
const LOOT = kindOf('loot')
const EXPLODE = kindOf('explode')
const RAPID = defOf((e) => e.type === 'copy-chain' && e.move === 'take').kind
const WILDFIRE = defOf((e) => e.type === 'copy-chain' && e.move === 'discard').kind
const COMBO = kindOf('combo')
const PICKPOCKET = kindOf('take-chosen')
const COUNTER = kindOf('reflect')
const WIELD = kindOf('double')
const SHIELD = kindOf('shield')
const SELF = kindOf('extra-turn')
const COMMON = CARD_DEFS.find((d) => d.rarity === 'common' && d.kind !== BURGLE)!.kind

let nextCard = 0
function cards(kind: string, n = 1): Card[] {
  return Array.from({ length: n }, () => ({ id: `b${++nextCard}`, kind }))
}

function table(hands: Card[][], turn = 0): GameState {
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
    drawPile: [],
    turn: { seat: turn, bonusPlays: 0 },
    phase: { kind: 'play', deadline: T0 + turnMs },
    log: [],
  }
}

function patch(state: GameState, seats: Record<string, Partial<Seat>>): GameState {
  return { ...state, seats: state.seats.map((s) => ({ ...s, ...seats[s.id] })) }
}

function ok(result: ActionResult): GameState {
  if (!result.ok) throw new Error(`Expected ok, got ${result.error}`)
  return result.state
}

function errorOf(result: ActionResult): string | undefined {
  return result.ok ? undefined : result.error
}

function play(seat: string, cardId: string, target?: string, more: Partial<PlayAction> = {}) {
  return { type: 'play' as const, seat, cardId, ...(target ? { target } : {}), ...more }
}

function spots(seat: string, places: number[][]): ChooseSpotsAction {
  return { type: 'choose', seat, spots: places }
}

// Plays at T0 and closes its window with no answer, at T0 + windowMs.
function resolve(state: GameState, action: PlayAction): GameState {
  return advance(ok(applyAction(state, action, T0)), T0 + windowMs)
}

function choiceOf(state: GameState): Extract<Phase, { kind: 'choice' }> {
  if (state.phase.kind !== 'choice') throw new Error(`Expected a choice, got ${state.phase.kind}`)
  return state.phase
}

function blinds(state: GameState): BlindChoice[] {
  return choiceOf(state).choices.filter((c): c is BlindChoice => c.kind === 'blind')
}

function hand(state: GameState, seat: number): string[] {
  return state.seats[seat].hand.map((c) => c.id)
}

function since(before: GameState, after: GameState): LogEntry[] {
  return after.log.slice(before.log.length)
}

const AT = T0 + windowMs

describe('a face-down pick', () => {
  function burgled() {
    const mine = cards(BURGLE, 2)
    const theirs = cards(SELF, 5)
    const state = table([mine, theirs, cards(SELF, 3)])
    // Arranged by its owner: the face-down places follow this order, not the deal's.
    const order = [theirs[3], theirs[0], theirs[4], theirs[1], theirs[2]]
    const arranged = ok(
      applyAction(state, { type: 'arrange', seat: 'p1', order: order.map((c) => c.id) }, T0),
    )
    return {
      mine,
      theirs,
      order,
      state: arranged,
      opened: resolve(arranged, play('p0', mine[0].id, 'p1')),
    }
  }

  test('opens for the player with the count and the hand it picks from, for 15 seconds', () => {
    const { mine, opened } = burgled()
    expect(opened.phase).toEqual({
      kind: 'choice',
      played: { seat: 'p0', card: mine[0], target: 'p1' },
      strike: { player: 'p0', target: 'p1', turned: false },
      repeats: 0,
      choices: [{ kind: 'blind', seat: 'p0', from: 'p1', count: 2 }],
      deadline: AT + choiceMs,
    })
  })

  test('gives exactly the cards at the places picked, in the order their owner arranged', () => {
    const { mine, order, opened } = burgled()
    const after = ok(applyAction(opened, spots('p0', [[4, 1]]), AT + 2))
    expect(hand(after, 0)).toEqual([mine[1].id, order[4].id, order[1].id])
    expect(hand(after, 1)).toEqual([order[0], order[2], order[3]].map((c) => c.id))
    expect(since(opened, after)[0]).toEqual({
      at: AT + 2,
      type: 'took',
      seat: 'p0',
      from: 'p1',
      count: 2,
      cards: [order[4], order[1]],
    })
    expect(after.phase).toEqual({ kind: 'play', deadline: AT + 2 + turnMs })
  })

  test('a hand arranged again while the pick is open is picked in its new order', () => {
    const { theirs, opened } = burgled()
    const bluff = [theirs[2], theirs[1], theirs[0], theirs[4], theirs[3]]
    const moved = ok(
      applyAction(opened, { type: 'arrange', seat: 'p1', order: bluff.map((c) => c.id) }, AT + 1),
    )
    expect(choiceOf(moved).deadline).toBe(AT + choiceMs)
    const after = ok(applyAction(moved, spots('p0', [[0, 4]]), AT + 2))
    expect(hand(after, 0).slice(1)).toEqual([bluff[0].id, bluff[4].id])
  })

  test('validates the places', () => {
    const { opened } = burgled()
    const tried = (action: unknown) =>
      errorOf(applyAction(opened, action as ChooseSpotsAction, AT + 1))
    expect(tried(spots('p1', [[0, 1]]))).toBe('not-your-choice')
    expect(tried(spots('nobody', [[0, 1]]))).toBe('unknown-seat')
    expect(tried(spots('p0', [[0]]))).toBe('wrong-count')
    expect(tried(spots('p0', [[0, 1, 2]]))).toBe('wrong-count')
    expect(
      tried(
        spots('p0', [
          [0, 1],
          [2, 3],
        ]),
      ),
    ).toBe('wrong-count')
    expect(tried(spots('p0', []))).toBe('wrong-count')
    expect(tried({ type: 'choose', seat: 'p0', spots: 'all' })).toBe('wrong-count')
    expect(tried({ type: 'choose', seat: 'p0', spots: [3] })).toBe('wrong-count')
    expect(tried(spots('p0', [[0, 5]]))).toBe('bad-spot')
    expect(tried(spots('p0', [[-1, 0]]))).toBe('bad-spot')
    expect(tried(spots('p0', [[0.5, 1]]))).toBe('bad-spot')
    expect(tried({ type: 'choose', seat: 'p0', spots: [['0', 1]] })).toBe('bad-spot')
    expect(tried(spots('p0', [[2, 2]]))).toBe('duplicate-card')
    // A face-down pick takes places, never card ids.
    const ids = { type: 'choose', seat: 'p0', cardIds: hand(opened, 1).slice(0, 2) }
    expect(tried(ids)).toBe('not-your-choice')
    const plain = table([cards(SELF, 2), cards(SELF, 2)])
    expect(errorOf(applyAction(plain, spots('p0', [[0]]), T0))).toBe('wrong-phase')
  })

  test('places can’t answer a face-up pick', () => {
    const mine = cards(PICKPOCKET, 2)
    const opened = resolve(
      table([mine, cards(SELF, 4), cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1'),
    )
    expect(errorOf(applyAction(opened, spots('p0', [[0]]), AT + 1))).toBe('not-your-choice')
  })

  test('runs out to random places, marking nobody away', () => {
    const { opened } = burgled()
    const after = advance(opened, AT + choiceMs)
    expect(hand(after, 0)).toHaveLength(3)
    expect(after.seats.map((s) => s.away)).toEqual([false, false, false])
    expect(after.phase).toEqual({ kind: 'play', deadline: AT + choiceMs + turnMs })
  })

  test('an away picker gets the bot delay and random places', () => {
    const { mine, state } = burgled()
    const away = patch(state, { p0: { away: true } })
    const opened = resolve(away, play('p0', mine[0].id, 'p1'))
    expect(choiceOf(opened).deadline).toBe(AT + botDelayMs)
    const after = advance(opened, AT + botDelayMs)
    expect(hand(after, 0)).toHaveLength(3)
  })

  test('marking the picker away makes the pick at once', () => {
    const { opened } = burgled()
    const after = ok(applyAction(opened, { type: 'setAway', seat: 'p0', away: true }, AT + 3))
    expect(hand(after, 0)).toHaveLength(3)
    expect(after.log.find((e) => e.type === 'took')).toMatchObject({ at: AT + 3 })
  })

  test.each([2, 1])(
    'a target holding %i, no more than the count, hands them over with no pick',
    (held) => {
      const mine = cards(BURGLE, 2)
      const theirs = cards(SELF, held)
      const state = table([mine, theirs, cards(SELF, 3)])
      const after = resolve(state, play('p0', mine[0].id, 'p1'))
      expect(after.phase.kind).toBe('play')
      // A whole hand moves in id order, so how it was arranged stays private.
      expect(hand(after, 0)).toEqual([mine[1].id, ...theirs.map((c) => c.id)])
    },
  )

  test('never touches its input', () => {
    const { opened } = burgled()
    const snapshot = structuredClone(opened)
    applyAction(opened, spots('p0', [[0, 1]]), AT + 1)
    advance(opened, AT + choiceMs)
    expect(opened).toEqual(snapshot)
  })
})

describe('the cards that pick face down', () => {
  test('Adrenaline Rush picks one, then offers its optional play', () => {
    const mine = [...cards(RUSH), ...cards(SELF, 2)]
    const theirs = cards(SELF, 3)
    const opened = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    expect(blinds(opened)).toEqual([{ kind: 'blind', seat: 'p0', from: 'p1', count: 1 }])
    const after = ok(applyAction(opened, spots('p0', [[2]]), AT + 1))
    expect(hand(after, 0).at(-1)).toBe(theirs[2].id)
    expect(after.phase).toEqual({ kind: 'play', deadline: AT + 1 + turnMs, optional: true })
  })

  test('Apprehend picks one, then marks the skip', () => {
    const mine = cards(APPREHEND, 2)
    const theirs = cards(SELF, 3)
    const opened = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    expect(choiceOf(opened)).toMatchObject({
      choices: [{ kind: 'blind', from: 'p1', count: 1 }],
      step: { kind: 'skip' },
    })
    expect(opened.seats[1].skipNext).toBe(false)
    const after = ok(applyAction(opened, spots('p0', [[1]]), AT + 1))
    expect(hand(after, 0).at(-1)).toBe(theirs[1].id)
    expect(
      since(opened, after)
        .slice(0, 2)
        .map((e) => e.type),
    ).toEqual(['took', 'marked'])
    expect(after.seats[1].skipNext).toBe(false)
    expect(after.log).toContainEqual({ at: AT + 1, type: 'skipped', seat: 'p1' })
  })

  test('Burn discards the cards at the places picked, face up', () => {
    const mine = cards(BURN, 2)
    const theirs = cards(SELF, 5)
    const opened = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    expect(blinds(opened)).toEqual([
      { kind: 'blind', seat: 'p0', from: 'p1', count: 3, discard: true },
    ])
    const after = ok(applyAction(opened, spots('p0', [[0, 2, 4]]), AT + 1))
    const burned = [theirs[0], theirs[2], theirs[4]]
    expect(after.discard.slice(-3)).toEqual(burned)
    expect(after.log).toContainEqual({ at: AT + 1, type: 'burned', seat: 'p1', cards: burned })
    expect(hand(after, 0)).toEqual([mine[1].id])
  })

  test.each([
    [9, 4],
    [5, 2],
    [4, 1],
  ])('Purify on %i cards picks %i, never taking the hand below 3', (held, count) => {
    const mine = cards(PURIFY, 2)
    const theirs = cards(SELF, held)
    const opened = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    expect(blinds(opened)).toEqual([
      { kind: 'blind', seat: 'p0', from: 'p1', count, discard: true },
    ])
    const all = Array.from({ length: count }, (_, i) => i)
    expect(errorOf(applyAction(opened, spots('p0', [[...all, count]]), AT))).toBe('wrong-count')
    expect(hand(ok(applyAction(opened, spots('p0', [all]), AT)), 1)).toHaveLength(held - count)
  })

  test('Purify on 3 cards picks nothing', () => {
    const mine = cards(PURIFY, 2)
    const after = resolve(
      table([mine, cards(SELF, 3), cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1'),
    )
    expect(after.phase.kind).toBe('play')
    expect(hand(after, 1)).toHaveLength(3)
  })

  test('Blazing Uppercut picks 4 from a hand of 8 or more, counted before the discard', () => {
    const mine = cards(UPPERCUT, 2)
    const opened = resolve(
      table([mine, cards(SELF, 8), cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1'),
    )
    expect(blinds(opened)).toMatchObject([{ count: 4, discard: true }])
  })

  test('Rough ’Em Up picks 2 to discard, then 1 to steal while they still hold more', () => {
    const mine = cards(ROUGH, 3)
    const theirs = cards(SELF, 6)
    const opened = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    expect(choiceOf(opened)).toMatchObject({
      choices: [{ kind: 'blind', from: 'p1', count: 2, discard: true }],
      step: { kind: 'steal' },
    })
    const stealing = ok(applyAction(opened, spots('p0', [[0, 1]]), AT + 1))
    expect(stealing.discard.slice(-2)).toEqual([theirs[0], theirs[1]])
    expect(stealing.phase).toEqual({
      kind: 'choice',
      played: choiceOf(opened).played,
      strike: choiceOf(opened).strike,
      repeats: 0,
      choices: [{ kind: 'blind', seat: 'p0', from: 'p1', count: 1 }],
      deadline: AT + 1 + choiceMs,
    })
    const after = ok(applyAction(stealing, spots('p0', [[3]]), AT + 2))
    expect(hand(after, 0)).toEqual([mine[1].id, mine[2].id, theirs[5].id])
    expect(
      since(opened, after)
        .slice(0, 2)
        .map((e) => e.type),
    ).toEqual(['burned', 'took'])
  })

  test('Rough ’Em Up steals nothing once they hold no more than the player', () => {
    const mine = cards(ROUGH, 4)
    const opened = resolve(
      table([mine, cards(SELF, 5), cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1'),
    )
    const after = ok(applyAction(opened, spots('p0', [[0, 1]]), AT + 1))
    expect(after.phase.kind).toBe('play')
    expect(hand(after, 1)).toHaveLength(3)
  })

  test('Rapid Strikes picks again for each copy, each pick its own', () => {
    const mine = [...cards(RAPID), ...cards(BURGLE)]
    const theirs = [...cards(SHIELD), ...cards(BURGLE), ...cards(SHIELD)]
    let s = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    s = ok(applyAction(s, spots('p0', [[1]]), AT + 1))
    expect(choiceOf(s)).toMatchObject({
      choices: [{ from: 'p1', count: 1 }],
      step: { kind: 'chain' },
    })
    s = ok(applyAction(s, spots('p0', [[0]]), AT + 2))
    expect(s.phase.kind).toBe('play')
    expect(s.log.filter((e) => e.type === 'took')).toHaveLength(2)
    expect(hand(s, 1)).toEqual([theirs[2].id])
  })

  test('Wildfire picks two again while the player holds a copy of both', () => {
    const mine = [...cards(WILDFIRE), ...cards(BURN)]
    const theirs = [...cards(BURN, 2), ...cards(SHIELD, 3)]
    let s = resolve(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    s = ok(applyAction(s, spots('p0', [[0, 1]]), AT + 1))
    expect(blinds(s)).toMatchObject([{ from: 'p1', count: 2, discard: true }])
    s = ok(applyAction(s, spots('p0', [[0, 1]]), AT + 2))
    expect(s.phase.kind).toBe('play')
    expect(hand(s, 1)).toHaveLength(1)
  })

  test('Full Combo picks from the take player, then from the discard player, then draws', () => {
    const mine = cards(COMBO, 2)
    const second = cards(SELF, 4)
    const first = cards(SELF, 4)
    const state = { ...table([mine, first, second]), discard: cards(SHIELD, 3) }
    const opened = resolve(state, play('p0', mine[0].id, 'p1', { secondTarget: 'p2' }))
    expect(choiceOf(opened)).toMatchObject({
      choices: [{ kind: 'blind', from: 'p1', count: 1 }],
      step: { kind: 'combo-discard' },
    })
    const discarding = ok(applyAction(opened, spots('p0', [[3]]), AT + 1))
    expect(choiceOf(discarding)).toMatchObject({
      choices: [{ kind: 'blind', from: 'p2', count: 1, discard: true }],
      step: { kind: 'draw' },
    })
    const after = ok(applyAction(discarding, spots('p0', [[0]]), AT + 2))
    expect(since(opened, after).map((e) => e.type)).toEqual(['took', 'burned', 'drew', 'turn'])
    expect(hand(after, 0)).toHaveLength(1 + 1 + 1)
    expect(hand(after, 0)[1]).toBe(first[3].id)
    expect(hand(after, 2)).toEqual(second.slice(1).map((c) => c.id))
  })

  test('Full Combo at the same player twice picks the second from what is left', () => {
    const mine = cards(COMBO, 2)
    const theirs = cards(SELF, 3)
    const opened = resolve(
      table([mine, theirs, cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1', { secondTarget: 'p1' }),
    )
    const discarding = ok(applyAction(opened, spots('p0', [[0]]), AT + 1))
    expect(blinds(discarding)).toMatchObject([{ from: 'p1', count: 1 }])
    const after = ok(applyAction(discarding, spots('p0', [[0]]), AT + 2))
    expect(after.log.filter((e) => e.type === 'burned')).toEqual([
      { at: AT + 2, type: 'burned', seat: 'p1', cards: [theirs[1]] },
    ])
    expect(hand(after, 1)).toEqual([theirs[2].id])
  })
})

describe("Rough 'Em Up", () => {
  test('turned, the Counterattacker discards from and steals from the original player', () => {
    const mine = [...cards(ROUGH), ...cards(SELF, 5)]
    const theirs = [...cards(COUNTER), ...cards(SELF)]
    let s = ok(applyAction(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, { type: 'counter', seat: 'p1', cardId: theirs[0].id }, T0 + 1))
    s = advance(s, T0 + 1 + windowMs)
    const at = T0 + 1 + windowMs
    expect(choiceOf(s)).toMatchObject({ strike: { player: 'p1', target: 'p0', turned: true } })
    expect(blinds(s)).toEqual([{ kind: 'blind', seat: 'p1', from: 'p0', count: 2, discard: true }])
    s = ok(applyAction(s, spots('p1', [[0, 1]]), at + 1))
    expect(choiceOf(s).step).toBeUndefined()
    expect(blinds(s)).toEqual([{ kind: 'blind', seat: 'p1', from: 'p0', count: 1 }])
    s = ok(applyAction(s, spots('p1', [[0]]), at + 2))
    expect(s.phase.kind).toBe('play')
    expect(s.log.filter((e) => e.type === 'burned' || e.type === 'took')).toEqual([
      { at: at + 1, type: 'burned', seat: 'p0', cards: [mine[1], mine[2]] },
      { at: at + 2, type: 'took', seat: 'p1', from: 'p0', count: 1, cards: [mine[3]] },
    ])
  })

  test('a target it empties stays in until the turn ends, then is out', () => {
    const mine = cards(ROUGH)
    const theirs = cards(SELF, 3)
    const state = { ...table([mine, theirs, cards(SELF, 2)]), turn: { seat: 0, bonusPlays: 1 } }
    let s = resolve(state, play('p0', mine[0].id, 'p1'))
    s = ok(applyAction(s, spots('p0', [[0, 2]]), AT + 1))
    // The steal takes p1's last card with no pick.
    expect(hand(s, 0)).toEqual([theirs[1].id])
    expect(hand(s, 1)).toEqual([])
    expect(s.phase).toMatchObject({ kind: 'play', optional: true })
    expect(s.seats[1].out).toBe(false)
    expect(s.finishOrder).toEqual([])
    s = ok(applyAction(s, { type: 'endTurn', seat: 'p0' }, AT + 2))
    expect(s.seats[1].out).toBe(true)
    expect(s.finishOrder).toEqual([['p1']])
  })
})

describe('Looting Spree', () => {
  test('with a Dual Wield the whole loop runs twice', () => {
    const mine = [...cards(LOOT), ...cards(WIELD)]
    const theirs = cards(COMMON, 4)
    let s = resolve(
      table([mine, theirs, cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1', { with: mine[1].id }),
    )
    expect(choiceOf(s).repeats).toBe(1)
    s = ok(applyAction(s, { type: 'pickRarity', seat: 'p0', rarity: 'legendary' }, AT + 1))
    s = ok(applyAction(s, spots('p0', [[0]]), AT + 2))
    // A miss ends the first run; the second starts with its own rarity.
    expect(choiceOf(s)).toMatchObject({
      repeats: 0,
      choices: [{ kind: 'rarity' }],
      step: { kind: 'pull' },
    })
    expect(choiceOf(s).step).not.toHaveProperty('again')
    expect(viewFor(s, 'p0').phase).not.toHaveProperty('again')
    s = ok(applyAction(s, { type: 'pickRarity', seat: 'p0', rarity: 'legendary' }, AT + 3))
    s = ok(applyAction(s, spots('p0', [[0]]), AT + 4))
    expect(s.phase.kind).toBe('play')
    expect(hand(s, 1)).toHaveLength(2)
  })

  test('only the rarity pick after a match is marked again, in every view', () => {
    const mine = cards(LOOT, 2)
    let s = resolve(table([mine, cards(COMMON, 3), cards(SELF, 2)]), play('p0', mine[0].id, 'p1'))
    expect(viewFor(s, 'p0').phase).not.toHaveProperty('again')
    s = ok(applyAction(s, { type: 'pickRarity', seat: 'p0', rarity: 'common' }, AT + 1))
    s = ok(applyAction(s, spots('p0', [[0]]), AT + 2))
    expect(choiceOf(s).step).toEqual({ kind: 'pull', again: true })
    for (const seat of ['p0', 'p1', 'p2', null]) {
      expect(viewFor(s, seat).phase).toMatchObject({ kind: 'choice', again: true })
    }
  })

  test('turned, the Counterattacker picks every rarity and every pull from the original player', () => {
    const mine = [...cards(LOOT), ...cards(COMMON, 3)]
    const theirs = [...cards(COUNTER), ...cards(SELF, 2)]
    let s = ok(applyAction(table([mine, theirs, cards(SELF, 2)]), play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, { type: 'counter', seat: 'p1', cardId: theirs[0].id }, T0 + 1))
    s = advance(s, T0 + 1 + windowMs)
    const at = T0 + 1 + windowMs
    expect(choiceOf(s)).toMatchObject({
      strike: { player: 'p1', target: 'p0', turned: true },
      choices: [{ kind: 'rarity', seat: 'p1' }],
    })
    expect(viewFor(s, 'p1').phase).toMatchObject({ mine: { kind: 'rarity', from: 'p0' } })
    expect(errorOf(applyAction(s, { type: 'pickRarity', seat: 'p0', rarity: 'common' }, at))).toBe(
      'not-your-choice',
    )
    s = ok(applyAction(s, { type: 'pickRarity', seat: 'p1', rarity: 'common' }, at + 1))
    expect(blinds(s)).toEqual([{ kind: 'blind', seat: 'p1', from: 'p0', count: 1 }])
    s = ok(applyAction(s, spots('p1', [[0]]), at + 2))
    expect(choiceOf(s)).toMatchObject({
      choices: [{ kind: 'rarity', seat: 'p1' }],
      step: { kind: 'pull', again: true },
    })
    s = ok(applyAction(s, { type: 'pickRarity', seat: 'p1', rarity: 'legendary' }, at + 3))
    expect(blinds(s)).toEqual([{ kind: 'blind', seat: 'p1', from: 'p0', count: 1 }])
    s = ok(applyAction(s, spots('p1', [[1]]), at + 4))
    expect(s.phase.kind).toBe('play')
    expect(s.log.filter((e) => e.type === 'took')).toEqual([
      { at: at + 2, type: 'took', seat: 'p1', from: 'p0', count: 1, cards: [mine[1]] },
      { at: at + 4, type: 'took', seat: 'p1', from: 'p0', count: 1, cards: [mine[3]] },
    ])
    expect(hand(s, 0)).toEqual([mine[2].id])
  })
})

describe('Corpse Explosion', () => {
  function exploded(hands: Card[][]) {
    const mine = cards(EXPLODE, 2)
    const state = table([mine, ...hands])
    return { mine, state, opened: resolve(state, play('p0', mine[0].id)) }
  }

  test('each round is its own pick, one face-down card from every player it hits', () => {
    const { mine, opened } = exploded([cards(SELF, 3), cards(SELF, 4), cards(SELF, 2)])
    expect(opened.log.at(-1)).toEqual({
      at: AT,
      type: 'explosion',
      seat: 'p0',
      card: mine[0],
      round: 1,
    })
    expect(choiceOf(opened)).toMatchObject({ step: { kind: 'explode', round: 1 } })
    expect(blinds(opened)).toEqual(
      ['p1', 'p2', 'p3'].map((from) => ({
        kind: 'blind',
        seat: 'p0',
        from,
        count: 1,
        discard: true,
      })),
    )
    // One answer covers every hand of the round, in the order the choices list them.
    expect(errorOf(applyAction(opened, spots('p0', [[0], [0]]), AT + 1))).toBe('wrong-count')
    const after = ok(applyAction(opened, spots('p0', [[2], [0], [1]]), AT + 1))
    expect(after.seats.map((s) => s.hand.length)).toEqual([1, 2, 3, 1])
    expect(after.phase.kind).toBe('play')
  })

  test('a round that empties someone goes off again, numbered, until one empties nobody', () => {
    const p1 = cards(SELF, 1)
    const p2 = cards(SELF, 3)
    const p3 = cards(SELF, 2)
    const { mine, opened } = exploded([p1, p2, p3])
    // p1's last card goes with no pick; p0 picks from p2 and p3.
    expect(blinds(opened).map((c) => [c.from, c.picked])).toEqual([
      ['p1', [p1[0].id]],
      ['p2', undefined],
      ['p3', undefined],
    ])
    const two = ok(applyAction(opened, spots('p0', [[0], [0]]), AT + 1))
    expect(two.log.filter((e) => e.type === 'explosion')).toEqual([
      { at: AT, type: 'explosion', seat: 'p0', card: mine[0], round: 1 },
      { at: AT + 1, type: 'explosion', seat: 'p0', card: mine[0], round: 2 },
    ])
    expect(choiceOf(two)).toMatchObject({
      step: { kind: 'explode', round: 2 },
      deadline: AT + 1 + choiceMs,
    })
    // Round 2: p3's last card goes with no pick, and that empties p3, so round 3 follows.
    expect(blinds(two).map((c) => c.from)).toEqual(['p2', 'p3'])
    // Round 3 takes p2's last card with no pick, which empties nobody new after it.
    const three = ok(applyAction(two, spots('p0', [[1]]), AT + 2))
    const rounds = three.log.flatMap((e) => (e.type === 'explosion' ? [e.round] : []))
    expect(rounds).toEqual([1, 2, 3])
    expect(three.log.filter((e) => e.type === 'burned').map((e) => e.seat)).toEqual([
      'p1',
      'p2',
      'p3',
      'p2',
      'p3',
      'p2',
    ])
    expect(three.finishOrder).toEqual([['p1', 'p2', 'p3']])
    expect(three.phase).toEqual({ kind: 'over', winners: ['p0'], tie: false })
  })

  test('doubled, the second strike counts its rounds on from the first', () => {
    const mine = [...cards(EXPLODE), ...cards(WIELD), ...cards(SELF)]
    const p2 = cards(SELF, 3)
    let s = resolve(
      table([mine, cards(SELF, 1), p2, cards(SELF, 5)]),
      play('p0', mine[0].id, undefined, { with: mine[1].id }),
    )
    expect(choiceOf(s)).toMatchObject({ repeats: 1, step: { kind: 'explode', round: 1 } })
    // Round 1 empties p1, so round 2 follows from p2 and p3.
    s = ok(applyAction(s, spots('p0', [[0], [0]]), AT + 1))
    expect(choiceOf(s)).toMatchObject({ repeats: 1, step: { kind: 'explode', round: 2 } })
    s = ok(applyAction(s, spots('p0', [[0], [0]]), AT + 2))
    // Round 2 empties nobody: the second strike opens as round 3, not round 1.
    expect(choiceOf(s)).toMatchObject({ repeats: 0, step: { kind: 'explode', round: 3 } })
    expect(viewFor(s, 'p2').phase).toMatchObject({ kind: 'choice', round: 3 })
    // p2's last card goes with no pick, which empties p2, so round 4 picks from p3 alone.
    s = ok(applyAction(s, spots('p0', [[0]]), AT + 3))
    expect(choiceOf(s)).toMatchObject({ repeats: 0, step: { kind: 'explode', round: 4 } })
    s = ok(applyAction(s, spots('p0', [[0]]), AT + 4))
    const rounds = s.log.flatMap((e) => (e.type === 'explosion' ? [e.round] : []))
    expect(rounds).toEqual([1, 2, 3, 4])
    expect(s.phase.kind).toBe('play')
  })

  test('a later play of the same card counts from 1 again', () => {
    const mine = [...cards(EXPLODE), ...cards(SELF, 2)]
    const state = table([mine, cards(SELF, 3), cards(SELF, 3)])
    const earlier: LogEntry[] = [
      { at: 1, type: 'play', seat: 'p0', card: mine[0] },
      { at: 1, type: 'explosion', seat: 'p0', card: mine[0], round: 2 },
    ]
    const opened = resolve({ ...state, log: earlier }, play('p0', mine[0].id))
    expect(choiceOf(opened)).toMatchObject({ step: { kind: 'explode', round: 1 } })
  })

  test('a round where every hand goes with no pick runs straight through', () => {
    const { opened } = exploded([cards(SELF, 1), cards(SELF, 1)])
    expect(opened.phase).toEqual({ kind: 'over', winners: ['p0'], tie: false })
    expect(opened.log.filter((e) => e.type === 'explosion')).toHaveLength(1)
  })

  test('the rounds a timer runs out on are picked at random', () => {
    const { opened } = exploded([cards(SELF, 2), cards(SELF, 3)])
    const after = advance(opened, AT + choiceMs)
    expect(after.seats.map((s) => s.hand.length)).toEqual([1, 1, 2])
  })

  test('turned, the Counterattacker picks from the original player alone', () => {
    const mine = [...cards(EXPLODE), ...cards(SELF, 3)]
    const theirs = [...cards(COUNTER), ...cards(SELF, 2)]
    const state = table([mine, theirs, cards(SELF, 2)])
    let s = ok(applyAction(state, play('p0', mine[0].id), T0))
    s = ok(applyAction(s, { type: 'counter', seat: 'p1', cardId: theirs[0].id }, T0 + 1))
    const opened = advance(s, T0 + 1 + windowMs)
    expect(opened.log.at(-1)).toMatchObject({ type: 'explosion', seat: 'p1', round: 1 })
    expect(blinds(opened)).toEqual([
      { kind: 'blind', seat: 'p1', from: 'p0', count: 1, discard: true },
    ])
  })
})

describe('Counterattack and Dual Wield', () => {
  test('after a Counterattack the player who turned the card picks', () => {
    const mine = [...cards(BURGLE), ...cards(SELF, 4)]
    const theirs = [...cards(COUNTER), ...cards(SELF, 2)]
    const state = table([mine, theirs, cards(SELF, 2)])
    let s = ok(applyAction(state, play('p0', mine[0].id, 'p1'), T0))
    s = ok(applyAction(s, { type: 'counter', seat: 'p1', cardId: theirs[0].id }, T0 + 1))
    const opened = advance(s, T0 + 1 + windowMs)
    expect(blinds(opened)).toEqual([{ kind: 'blind', seat: 'p1', from: 'p0', count: 2 }])
    expect(errorOf(applyAction(opened, spots('p0', [[0, 1]]), T0 + windowMs + 2))).toBe(
      'not-your-choice',
    )
    const after = ok(applyAction(opened, spots('p1', [[3, 0]]), T0 + windowMs + 2))
    expect(hand(after, 1).slice(-2)).toEqual([mine[4].id, mine[1].id])
  })

  test('with a Dual Wield the pick happens twice', () => {
    const mine = [...cards(BURGLE), ...cards(WIELD), ...cards(SELF, 1)]
    const theirs = cards(SELF, 6)
    let s = resolve(
      table([mine, theirs, cards(SELF, 2)]),
      play('p0', mine[0].id, 'p1', { with: mine[1].id }),
    )
    expect(choiceOf(s)).toMatchObject({ repeats: 1, choices: [{ from: 'p1', count: 2 }] })
    s = ok(applyAction(s, spots('p0', [[0, 1]]), AT + 1))
    expect(choiceOf(s)).toMatchObject({
      repeats: 0,
      choices: [{ from: 'p1', count: 2 }],
      deadline: AT + 1 + choiceMs,
    })
    s = ok(applyAction(s, spots('p0', [[0, 1]]), AT + 2))
    expect(hand(s, 0)).toEqual([mine[2], ...theirs.slice(0, 4)].map((c) => c.id))
  })
})

describe('views of a face-down pick', () => {
  function opened() {
    const mine = cards(BURGLE, 2)
    const theirs = cards(SELF, 5)
    return resolve(table([mine, theirs, cards(SELF, 3)]), play('p0', mine[0].id, 'p1'))
  }

  test('the picker sees how many places each hand has, and nothing of its cards', () => {
    const state = opened()
    const view = viewFor(state, 'p0')
    if (view.phase.kind !== 'choice') throw new Error('Expected a choice view')
    expect(view.phase.mine).toEqual({
      kind: 'blind',
      picks: [{ from: 'p1', count: 2, size: 5 }],
      discard: false,
    })
    const json = JSON.stringify(view)
    for (const id of hand(state, 1)) expect(json).not.toContain(`"${id}"`)
  })

  test('everyone sees who picks from whom, and nobody sees the cards', () => {
    const state = opened()
    for (const seat of [null, 'p0', 'p1', 'p2']) {
      const view = viewFor(state, seat)
      if (view.phase.kind !== 'choice') throw new Error('Expected a choice view')
      expect(view.phase.choices).toEqual([
        { seat: 'p0', kind: 'blind', count: 2, own: false, answered: false, from: 'p1' },
      ])
      if (seat !== 'p0') expect(view.phase).not.toHaveProperty('mine')
      const json = JSON.stringify(view)
      if (seat !== 'p1') for (const id of hand(state, 1)) expect(json).not.toContain(`"${id}"`)
      expect(json).not.toContain('"picked"')
      expect(json).not.toContain('"step"')
    }
  })

  test('the taken cards are named to the picker alone; discarded ones to everyone', () => {
    const state = opened()
    const after = ok(applyAction(state, spots('p0', [[0, 1]]), AT + 1))
    const taken = hand(state, 1).slice(0, 2)
    for (const seat of [null, 'p1', 'p2']) {
      const json = JSON.stringify(viewFor(after, seat))
      for (const id of taken) expect(json).not.toContain(`"${id}"`)
    }
    expect(viewFor(after, 'p0').log.find((e) => e.type === 'took')).toMatchObject({
      cards: [{ id: taken[0] }, { id: taken[1] }],
    })
  })

  test('a Corpse Explosion round shows its number and every hand to pick from', () => {
    const mine = cards(EXPLODE, 2)
    const state = resolve(table([mine, cards(SELF, 3), cards(SELF, 4)]), play('p0', mine[0].id))
    const view = viewFor(state, 'p0')
    if (view.phase.kind !== 'choice') throw new Error('Expected a choice view')
    expect(view.phase.round).toBe(1)
    expect(view.phase.mine).toEqual({
      kind: 'blind',
      picks: [
        { from: 'p1', count: 1, size: 3 },
        { from: 'p2', count: 1, size: 4 },
      ],
      discard: true,
    })
    expect(view.log.at(-1)).toEqual({
      at: AT,
      type: 'explosion',
      seat: 'p0',
      card: mine[0],
      round: 1,
    })
    const other = viewFor(state, 'p1')
    if (other.phase.kind !== 'choice') throw new Error('Expected a choice view')
    expect(other.phase.round).toBe(1)
    expect(other.phase.choices.map((c) => [c.from, c.discard])).toEqual([
      ['p1', true],
      ['p2', true],
    ])
  })
})
