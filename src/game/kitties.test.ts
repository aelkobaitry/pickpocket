import { describe, expect, test } from 'vitest'
import { CARD_DEFS, cardDef, isCancelCard, isCounterCard } from './cards'
import type { Effect } from './cards'
import type { Card, DeckList } from './deck'
import { advance, applyAction, legalTargets, newGame } from './engine'
import type { Action, GameState, Phase } from './types'
import { DEFAULT_GAME_CONFIG } from './types'
import { viewFor } from './view'
import { hitSeatsAmong } from './window'

const T0 = 1_000_000
const { turnMs, firstTurnMs, windowMs, choiceMs, ownChoiceMs, faceUpChoiceMs } = DEFAULT_GAME_CONFIG
const DECK: DeckList = Object.fromEntries(CARD_DEFS.map((d) => [d.kind, 4]))
const kindOf = (type: Effect['type']) => CARD_DEFS.find((d) => d.effect.type === type)!.kind
const FILLER = kindOf('double')
const CANCEL = kindOf('cancel')
const COUNTER = kindOf('reflect')
const SHIELD = kindOf('shield')
const RETREAT = kindOf('no-retreat')
const STEAL = CARD_DEFS.find((d) => d.effect.type === 'take-random')!.kind

let nextCard = 0
const card = (kind: string): Card => ({ id: `k${++nextCard}`, kind })

// p0 is a person and everyone else a kitty. seed changes every coin flip.
function table(hands: string[][], { turn = 0, seed = 1, first = false } = {}): GameState {
  const ids = hands.map((_, i) => `p${i}`)
  const base = newGame(ids, [seed, 2, 3, 4], T0, DECK, {}, ids.slice(1))
  const seats = base.seats.map((s, i) => ({
    ...s,
    hand: hands[i].map(card),
    firstTurnOver: !first,
  }))
  return {
    ...base,
    seats,
    drawPile: [],
    turn: { seat: turn, bonusPlays: 0 },
    phase: { kind: 'play', deadline: T0 + turnMs },
    log: [],
  }
}

function act(state: GameState, action: Action, now = T0): GameState {
  const result = applyAction(state, action, now)
  if (!result.ok) throw new Error(`Expected ok, got ${result.error}`)
  return result.state
}

const playFirst = (state: GameState, seat: string, target?: string, now = T0) =>
  act(
    state,
    {
      type: 'play',
      seat,
      cardId: state.seats.find((s) => s.id === seat)!.hand[0].id,
      ...(target ? { target } : {}),
    },
    now,
  )

const timed = (state: GameState) => state.phase as Exclude<Phase, { kind: 'over' }>
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1)

describe('a kitty’s turn', () => {
  test('takes 10 seconds of its first turn’s 2 minutes and of any later turn’s minute', () => {
    const seed = SEEDS.find(
      (s) => newGame(['p0', 'p1'], [s, 2, 3, 4], T0, DECK, {}, ['p1']).turn.seat === 1,
    )!
    const first = newGame(['p0', 'p1'], [seed, 2, 3, 4], T0, DECK, {}, ['p1'])
    expect(first.phase).toEqual({
      kind: 'play',
      deadline: T0 + firstTurnMs,
      kittyAt: T0 + 10_000,
    })

    const mine = playFirst(
      table([
        [FILLER, FILLER],
        [FILLER, FILLER],
      ]),
      'p0',
    )
    const theirs = advance(mine, T0 + windowMs)
    expect(theirs.phase).toEqual({
      kind: 'play',
      deadline: T0 + windowMs + turnMs,
      kittyAt: T0 + windowMs + 10_000,
    })
    expect(advance(theirs, T0 + windowMs + 9_999)).toBe(theirs)
    const played = advance(theirs, T0 + windowMs + 10_000)
    expect(played.phase.kind).toBe('window')
    expect(played.seats[1]).toMatchObject({ away: false, kitty: true })
    const entry = played.log.at(-1)!
    expect(entry).toMatchObject({ type: 'play', seat: 'p1', at: T0 + windowMs + 10_000 })
    expect(entry).not.toHaveProperty('auto')
  })

  test('picks any card in its hand and any player it may target', () => {
    const cards = new Set<number>()
    const targets = new Set<string>()
    for (const seed of SEEDS) {
      const start = table([[FILLER], [STEAL, STEAL, STEAL], [FILLER], [FILLER]], { seed, turn: 1 })
      const ready = { ...start, phase: { ...timed(start), kittyAt: T0 } as Phase }
      const { played } = advance(ready, T0).phase as Extract<Phase, { kind: 'window' }>
      cards.add(start.seats[1].hand.findIndex((c) => c.id === played.card.id))
      targets.add(played.target!)
    }
    expect(cards.size).toBe(3)
    expect([...targets].sort()).toEqual(['p0', 'p2', 'p3'])
  })

  test('uses an optional play too, 10 seconds in', () => {
    const start = table(
      [
        [FILLER, FILLER],
        [FILLER, FILLER, FILLER],
      ],
      { turn: 1 },
    )
    const opened = playFirst({ ...start, turn: { seat: 1, bonusPlays: 1 } }, 'p1')
    const more = advance(opened, T0 + windowMs)
    expect(more.phase).toEqual({
      kind: 'play',
      optional: true,
      deadline: T0 + windowMs + turnMs,
      kittyAt: T0 + windowMs + 10_000,
    })
    expect(advance(more, T0 + windowMs + 10_000).phase.kind).toBe('window')
  })

  describe('with a Dual Wield', () => {
    const DOUBLE = kindOf('double')
    // What p1 plays from this hand, by kind, over every seed.
    function plays(hand: string[]) {
      return SEEDS.map((seed) => {
        const start = table([[FILLER], hand, [FILLER]], { seed, turn: 1 })
        const ready = { ...start, phase: { ...timed(start), kittyAt: T0 } as Phase }
        const after = advance(ready, T0)
        const { played } = after.phase as Extract<Phase, { kind: 'window' }>
        return { card: played.card.kind, with: played.with?.kind, after }
      })
    }

    test('plays it with a card it can double, never alone', () => {
      const seen = new Set<string>()
      for (const play of plays([DOUBLE, STEAL, SHIELD, CANCEL, COUNTER])) {
        expect(play.card).not.toBe(DOUBLE)
        if (play.with === undefined) continue
        expect(play.with).toBe(DOUBLE)
        seen.add(play.card)
        expect(play.after.seats[1].hand).toHaveLength(3)
        expect(play.after.log.at(-1)).toMatchObject({ type: 'play', seat: 'p1' })
        expect(play.after.log.at(-1)).not.toHaveProperty('auto')
      }
      expect([...seen].sort()).toEqual([STEAL, SHIELD].sort())
    })

    test('plays another card when it holds nothing to double', () => {
      const cards = plays([DOUBLE, CANCEL, COUNTER]).map((play) => [play.card, play.with])
      expect([...new Set(cards.map(([card]) => card))].sort()).toEqual([CANCEL, COUNTER].sort())
      expect(cards.every(([, wield]) => wield === undefined)).toBe(true)
    })

    test('plays it alone only when it holds nothing else', () => {
      for (const play of plays([DOUBLE, DOUBLE])) {
        expect(play.card).toBe(DOUBLE)
        expect(play.with).toBeUndefined()
      }
    })

    test('a person’s turn that runs out still plays one card, whichever it is', () => {
      const seen = new Set<string>()
      for (const seed of SEEDS) {
        const start = table([[DOUBLE, STEAL], [FILLER]], { seed })
        const { played } = advance(start, T0 + turnMs).phase as Extract<Phase, { kind: 'window' }>
        expect(played.with).toBeUndefined()
        seen.add(played.card.kind)
      }
      expect([...seen].sort()).toEqual([DOUBLE, STEAL].sort())
    })
  })

  test('plays a second card after a No Retreat', () => {
    const start = table(
      [
        [FILLER, FILLER],
        [RETREAT, SHIELD, SHIELD],
      ],
      { turn: 1 },
    )
    const opened = playFirst(start, 'p1')
    const more = advance(opened, T0 + windowMs)
    expect(more.turn.seat).toBe(1)
    expect(more.phase).toMatchObject({ kind: 'play', kittyAt: T0 + windowMs + 10_000 })
    const second = advance(more, T0 + windowMs + 10_000)
    expect(second.phase).toMatchObject({ kind: 'window', played: { seat: 'p1' } })
    expect(second.seats[1].hand).toHaveLength(1)
  })

  test('a person’s turn has no kitty time', () => {
    const start = playFirst(
      table(
        [
          [FILLER, FILLER],
          [FILLER, FILLER],
        ],
        { turn: 1 },
      ),
      'p1',
    )
    expect(advance(start, T0 + windowMs).phase).toEqual({
      kind: 'play',
      deadline: T0 + windowMs + turnMs,
    })
  })
})

describe('a kitty’s picks', () => {
  test('a face-down pick takes half of its 15 seconds', () => {
    const start = table(
      [
        [FILLER, FILLER, FILLER, FILLER],
        [STEAL, FILLER],
      ],
      { turn: 1 },
    )
    const at = T0 + windowMs
    const picking = advance(playFirst(start, 'p1', 'p0'), at)
    expect(picking.phase).toMatchObject({
      kind: 'choice',
      deadline: at + choiceMs,
      kittyAt: at + 7_500,
    })
    expect(advance(picking, at + 7_499)).toBe(picking)
    const done = advance(picking, at + 7_500)
    expect(done.phase.kind).toBe('play')
    expect(done.seats[1].hand).toHaveLength(3)
  })

  test('a face-up pick takes 10 seconds of its minute', () => {
    const start = table(
      [
        [FILLER, FILLER],
        [kindOf('take-chosen'), FILLER],
      ],
      { turn: 1 },
    )
    const at = T0 + windowMs
    const picking = advance(playFirst(start, 'p1', 'p0'), at)
    expect(picking.phase).toMatchObject({
      kind: 'choice',
      deadline: at + faceUpChoiceMs,
      kittyAt: at + 10_000,
    })
    expect(advance(picking, at + 10_000).seats[1].hand).toHaveLength(2)
  })

  test('kitties give after 10 seconds while a person keeps the whole minute', () => {
    const start = table(
      [
        [FILLER, FILLER],
        [kindOf('collect'), FILLER],
        [FILLER, FILLER],
      ],
      {
        turn: 1,
      },
    )
    const at = T0 + windowMs
    const giving = advance(playFirst(start, 'p1'), at)
    expect(giving.phase).toMatchObject({ deadline: at + ownChoiceMs, kittyAt: at + 10_000 })

    const kittyGave = advance(giving, at + 10_000)
    expect(kittyGave.phase).toMatchObject({ kind: 'choice', deadline: at + ownChoiceMs })
    expect(kittyGave.phase).not.toHaveProperty('kittyAt')
    expect(viewFor(kittyGave, 'p0').phase).toMatchObject({
      choices: [
        { seat: 'p0', answered: false },
        { seat: 'p2', answered: true },
      ],
    })
    const mine = kittyGave.seats[0].hand[0].id
    const done = act(kittyGave, { type: 'choose', seat: 'p0', cardIds: [mine] }, at + 20_000)
    expect(done.phase.kind).toBe('play')
  })

  test('a person who answers first still waits for the kitty', () => {
    const start = table(
      [
        [FILLER, FILLER],
        [kindOf('collect'), FILLER],
        [FILLER, FILLER],
      ],
      {
        turn: 1,
      },
    )
    const at = T0 + windowMs
    const giving = advance(playFirst(start, 'p1'), at)
    const mine = giving.seats[0].hand[0].id
    const gave = act(giving, { type: 'choose', seat: 'p0', cardIds: [mine] }, at + 1_000)
    expect(gave.phase).toMatchObject({ kind: 'choice', kittyAt: at + 10_000 })
    expect(advance(gave, at + 10_000).phase.kind).toBe('play')
  })
})

describe('a kitty’s answer', () => {
  const answered = (state: GameState) => {
    const { phase } = state
    return phase.kind === 'window' && phase.alibis.length > 0
  }

  test.each([
    ['Decoy Trap', CANCEL, 'alibi'],
    ['Counterattack', COUNTER, 'counter'],
  ])('a kitty hit by a card uses its %s about half the time, 3.5 seconds in', (_, kind, type) => {
    let used = 0
    for (const seed of SEEDS) {
      const start = table([[STEAL, FILLER], [kind, FILLER, FILLER], [FILLER]], { seed })
      const open = playFirst(start, 'p0', 'p1')
      expect(open.phase).toMatchObject({ deadline: T0 + windowMs, kittyAt: T0 + 3_500 })
      expect(advance(open, T0 + 3_499)).toBe(open)
      const after = advance(open, T0 + 3_500)
      if (answered(after)) {
        used++
        expect(after.log.at(-1)).toMatchObject({ type, seat: 'p1', at: T0 + 3_500 })
        expect(after.phase).toMatchObject({ deadline: T0 + 3_500 + windowMs })
      } else {
        expect(after.phase).toEqual({
          kind: 'window',
          played: expect.anything(),
          alibis: [],
          deadline: T0 + windowMs,
        })
      }
    }
    expect(used).toBeGreaterThan(70)
    expect(used).toBeLessThan(130)
  })

  test('a kitty the card doesn’t hit keeps out of it, and the window shows no kitty time', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const start = table(
        [
          [STEAL, FILLER],
          [FILLER, FILLER, FILLER],
          [CANCEL, COUNTER],
        ],
        { seed },
      )
      const onKitty = playFirst(start, 'p0', 'p1')
      expect(answered(advance(onKitty, T0 + windowMs - 1))).toBe(false)
      const onNobody = playFirst(table([[FILLER, FILLER], [CANCEL], [CANCEL]], { seed }), 'p0')
      expect(onNobody.phase).not.toHaveProperty('kittyAt')
    }
  })

  test('the window looks the same whether or not the kitty holds an answer', () => {
    const windowSeen = (hand: string[]) => {
      const open = playFirst(table([[STEAL, FILLER], hand]), 'p0', 'p1')
      const { kittyAt, deadline } = timed(open)
      return { kittyAt, deadline }
    }
    expect(windowSeen([CANCEL, FILLER, FILLER])).toEqual(windowSeen([FILLER, FILLER, FILLER]))
  })

  test('a kitty whose own card is turned back on it may answer that', () => {
    const seen = new Set<string>()
    for (const seed of SEEDS) {
      const start = table(
        [
          [COUNTER, FILLER],
          [STEAL, CANCEL, FILLER],
        ],
        { seed, turn: 1 },
      )
      const open = playFirst(start, 'p1', 'p0')
      expect(open.phase).not.toHaveProperty('kittyAt')
      const cardId = open.seats[0].hand[0].id
      const turned = act(open, { type: 'counter', seat: 'p0', cardId }, T0 + 1_000)
      expect(turned.phase).toMatchObject({ kittyAt: T0 + 4_500 })
      seen.add((advance(turned, T0 + 4_500).phase as { alibis: unknown[] }).alibis.length + '')
    }
    expect([...seen].sort()).toEqual(['1', '2'])
  })
})

describe('whole games', () => {
  const total = (s: GameState) =>
    s.seats.reduce((sum, seat) => sum + seat.hand.length + seat.inFront.length, 0) +
    s.drawPile.length +
    s.discard.length

  test('one person and three kitties always reach an end, with nobody marked away', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      const ids = ['p0', 'p1', 'p2', 'p3']
      let now = T0
      let state = newGame(ids, [seed, 5, 6, 7], now, DECK, {}, ids.slice(1))
      const cards = total(state)
      for (let step = 0; state.phase.kind !== 'over'; step++) {
        expect(step).toBeLessThan(2_000)
        const { phase } = state
        if (phase.kind === 'play' && state.turn.seat === 0) {
          const played = state.seats[0].hand[0]
          const target =
            cardDef(played.kind).targeting === 'player' ? legalTargets(state, 'p0')[0] : undefined
          const second = target && cardDef(played.kind).secondTarget ? target : undefined
          state = act(
            state,
            {
              type: 'play',
              seat: 'p0',
              cardId: played.id,
              ...(target ? { target } : {}),
              ...(second ? { secondTarget: second } : {}),
            },
            now,
          )
        } else {
          const due = phase.kittyAt ?? phase.deadline
          expect(due).toBeLessThanOrEqual(phase.deadline)
          expect(advance(state, due - 1)).toBe(state)
          now = due
          if (phase.kind === 'window') {
            const before = phase.alibis.length
            const hit = hitSeatsAmong(state.seats, phase.played, phase.alibis)
            state = advance(state, now)
            if (state.phase.kind === 'window' && state.phase.alibis.length > before) {
              const answer = state.phase.alibis.at(-1)!
              expect(hit).toContain(answer.seat)
              expect(isCancelCard(answer.card.kind) || isCounterCard(answer.card.kind)).toBe(true)
            }
          } else state = advance(state, now)
        }
        expect(total(state)).toBe(cards)
      }
      expect(state.seats.slice(1).some((s) => s.away)).toBe(false)
      expect(state.log.some((e) => 'auto' in e && 'seat' in e && e.seat !== 'p0')).toBe(false)
    }
  })

  test('a browser sees when a kitty moves, never what it holds', () => {
    const start = playFirst(
      table([
        [STEAL, FILLER],
        [CANCEL, COUNTER, FILLER],
      ]),
      'p0',
      'p1',
    )
    const view = viewFor(start, 'p0')
    expect(view.phase).toMatchObject({ kittyAt: T0 + 3_500 })
    const text = JSON.stringify(view)
    for (const held of start.seats[1].hand) expect(text).not.toContain(`"${held.id}"`)
  })
})
