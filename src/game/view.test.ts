import { cardDef, isCancelCard } from './cards'
import { advance, applyAction, legalTargets, legalTargetsAmong, newGame } from './engine'
import type { ActionResult, Choice, GameState, Phase } from './types'
import type { PlayerView } from './view'
import { viewFor } from './view'

const T0 = 1_000_000

function ids(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `p${i}`)
}

function ok(result: ActionResult): GameState {
  if (!result.ok) throw new Error(`Expected ok, got ${result.error}`)
  return result.state
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeDeep)
    Object.freeze(value)
  }
  return value
}

// The test's own randomness, kept apart from the game's RNG.
function randomFrom(seed: number): (n: number) => number {
  let a = seed >>> 0
  return (n) => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
}

type ChoicePhase = Extract<Phase, { kind: 'choice' }>

function effectOf(phase: Phase): string | undefined {
  return phase.kind === 'window' || phase.kind === 'choice'
    ? cardDef(phase.played.card.kind).effect.type
    : undefined
}

function sourceSeat(choice: Choice): string {
  return choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat
}

function handOf(state: GameState, seat: string): string[] {
  return state.seats.find((s) => s.id === seat)!.hand.map((c) => c.id)
}

function step(s: GameState, r: (n: number) => number): GameState {
  const phase = s.phase
  if (phase.kind === 'over') return s
  const at = phase.deadline - 1
  if (r(12) === 0) {
    const seat = s.seats[r(s.seats.length)]
    return ok(applyAction(s, { type: 'setAway', seat: seat.id, away: !seat.away }, at))
  }
  if (phase.kind === 'play') {
    if (r(4) === 0) return advance(s, phase.deadline)
    const seat = s.seats[s.turn.seat]
    const card = seat.hand[r(seat.hand.length)]
    const legal = legalTargets(s, seat.id)
    const target =
      cardDef(card.kind).targeting === 'player' && legal.length > 0
        ? legal[r(legal.length)]
        : undefined
    const action = { type: 'play' as const, seat: seat.id, cardId: card.id }
    return ok(applyAction(s, target === undefined ? action : { ...action, target }, at))
  }
  if (phase.kind === 'window') {
    const holders = s.seats.filter((x) => !x.out && x.hand.some((c) => isCancelCard(c.kind)))
    if (holders.length > 0 && phase.alibis.length < 2 && r(2) === 0) {
      const seat = holders[r(holders.length)]
      const cardId = seat.hand.find((c) => isCancelCard(c.kind))!.id
      return ok(applyAction(s, { type: 'alibi', seat: seat.id, cardId }, at))
    }
    return advance(s, phase.deadline)
  }
  const open = phase.choices.filter((c) => !c.picked)
  if (open.length > 0 && r(4) !== 0) {
    const choice = open[r(open.length)]
    const pool = handOf(s, sourceSeat(choice))
    const cardIds: string[] = []
    while (cardIds.length < choice.count) {
      const id = pool[r(pool.length)]
      if (!cardIds.includes(id)) cardIds.push(id)
    }
    return ok(applyAction(s, { type: 'choose', seat: choice.seat, cardIds }, at))
  }
  return advance(s, phase.deadline)
}

const GAMES: [number, number][] = [3, 4, 5, 8].flatMap((players) =>
  [0, 1, 2, 3].map((seed): [number, number] => [players, seed]),
)

function* states(players: number, seed: number): Generator<GameState> {
  const r = randomFrom(seed * 101 + players)
  let s = freezeDeep(newGame(ids(players), [seed, players, 17, 4], T0))
  yield s
  for (let i = 0; i < 3000 && s.phase.kind !== 'over'; i++) {
    s = freezeDeep(step(s, r))
    yield s
  }
}

function findState(predicate: (s: GameState) => boolean): GameState {
  for (const [players, seed] of GAMES) {
    for (const s of states(players, seed)) if (predicate(s)) return s
  }
  throw new Error('No game reached that state')
}

function viewers(state: GameState): (string | null)[] {
  return [...state.seats.map((s) => s.id), null]
}

function ownOpenChoice(state: GameState, seat: string | null): Choice | undefined {
  if (seat === null || state.phase.kind !== 'choice') return undefined
  return state.phase.choices.find((c) => c.seat === seat && !c.picked)
}

function hiddenFrom(state: GameState, seat: string | null): string[] {
  const allowed = new Set(seat === null ? [] : handOf(state, seat))
  const open = ownOpenChoice(state, seat)
  if (open) handOf(state, sourceSeat(open)).forEach((id) => allowed.add(id))
  const hidden = [
    ...state.seats.filter((s) => s.id !== seat).flatMap((s) => s.hand.map((c) => c.id)),
    ...state.drawPile.map((c) => c.id),
  ]
  return hidden.filter((id) => !allowed.has(id))
}

function leaksIn(state: GameState, seat: string | null): string[] {
  const json = JSON.stringify(viewFor(state, seat))
  const leaks = hiddenFrom(state, seat).filter((id) => json.includes(`"${id}"`))
  for (const key of ['rng', 'drawPile', 'picked', 'pickFrom']) {
    if (json.includes(`"${key}"`)) leaks.push(key)
  }
  return leaks
}

function idsIn(view: PlayerView): string[] {
  const json = JSON.stringify(view)
  return [...json.matchAll(/"id":"(c\d+)"/g)].map((m) => m[1])
}

describe('viewFor never leaks hidden cards', () => {
  test.each(GAMES)(
    'at every step of a %i-player game (seed %i), for every seat and a watcher',
    (players, seed) => {
      let last: GameState | undefined
      for (const s of states(players, seed)) {
        for (const seat of viewers(s)) {
          expect(leaksIn(s, seat)).toEqual([])
          const view = viewFor(s, seat)
          expect(view.seats.map((x) => x.cardCount)).toEqual(s.seats.map((x) => x.hand.length))
          expect(view.drawCount).toBe(s.drawPile.length)
        }
        last = s
      }
      expect(last!.phase.kind).toBe('over')
    },
  )

  test('the whole-game runs reach Rummage picks, half-answered Shakedowns and Snatches', () => {
    let rummages = 0
    let partialShakedowns = 0
    let snatches = 0
    for (const [players, seed] of GAMES) {
      let last: GameState | undefined
      for (const s of states(players, seed)) {
        if (s.phase.kind === 'choice' && effectOf(s.phase) === 'take-chosen') rummages++
        if (
          s.phase.kind === 'choice' &&
          effectOf(s.phase) === 'collect' &&
          s.phase.choices.some((c) => c.picked) &&
          s.phase.choices.some((c) => !c.picked)
        ) {
          partialShakedowns++
        }
        if (last && effectOf(last.phase) === 'take-random') {
          if (s.log.slice(last.log.length).some((e) => e.type === 'took')) snatches++
        }
        last = s
      }
    }
    expect(rummages).toBeGreaterThan(5)
    expect(partialShakedowns).toBeGreaterThan(5)
    expect(snatches).toBeGreaterThan(5)
  })
})

describe('viewFor', () => {
  test("a view's seats give the same legal targets as the state, so the table offers what the engine accepts", () => {
    let checked = 0
    for (const [players, seed] of GAMES) {
      for (const s of states(players, seed)) {
        if (s.phase.kind !== 'play') continue
        const turn = s.seats[s.turn.seat].id
        const view = viewFor(s, turn)
        expect(legalTargetsAmong(view.seats, turn)).toEqual(legalTargets(s, turn))
        checked++
      }
    }
    expect(checked).toBeGreaterThan(100)
  })

  test('shows the seat its own hand face up and everyone else as counts', () => {
    const state = newGame(ids(4), [5, 6, 7, 8], T0)
    for (const seat of state.seats) {
      const view = viewFor(state, seat.id)
      expect(view.you).toBe(seat.id)
      expect(view.hand).toEqual(seat.hand)
      expect(view.seats).toEqual(
        state.seats.map((s) => ({
          id: s.id,
          cardCount: s.hand.length,
          out: false,
          shielded: false,
          away: false,
          extraPlays: 0,
        })),
      )
      expect(idsIn(view).sort()).toEqual(seat.hand.map((c) => c.id).sort())
    }
    const view = viewFor(state, 'p0')
    expect(view.drawCount).toBe(state.drawPile.length)
    expect(view.discard).toEqual([])
    expect(view.turn).toEqual({ seat: state.seats[state.turn.seat].id, playsLeft: 1 })
    expect(view.phase).toEqual({ kind: 'play', deadline: T0 + 60_000 })
    expect(view.config).toEqual({
      turnMs: 60_000,
      windowMs: 7_000,
      choiceMs: 15_000,
      botDelayMs: 1_500,
    })
  })

  test('a watcher sees the public table and no hand', () => {
    const state = findState((s) => s.discard.length > 3 && s.log.some((e) => e.type === 'took'))
    const view = viewFor(state, null)
    expect(view.you).toBeNull()
    expect(view.hand).toBeNull()
    expect(view.discard).toEqual(state.discard)
    expect(view.log).toEqual(state.log)
    expect(view.finishOrder).toEqual(state.finishOrder)
    expect(idsIn(view).every((id) => state.discard.some((c) => c.id === id))).toBe(true)
  })

  test('refuses a seat id that is not at the table', () => {
    const state = newGame(ids(3), [1, 1, 1, 1], T0)
    expect(() => viewFor(state, 'nobody')).toThrow()
  })

  test('the Rummage chooser sees the target hand in id order, not arrival order', () => {
    const state = findState((s) => s.phase.kind === 'choice' && effectOf(s.phase) === 'take-chosen')
    const phase = state.phase as ChoicePhase
    const target = phase.played.target!
    const seats = state.seats.map((s) =>
      s.id === target ? { ...s, hand: s.hand.slice().reverse() } : s,
    )
    const reversed = { ...state, seats }
    const a = viewFor(state, phase.choices[0].seat)
    const b = viewFor(reversed, phase.choices[0].seat)
    if (a.phase.kind !== 'choice' || b.phase.kind !== 'choice') throw new Error('Expected a choice')
    expect(b.phase.mine).toEqual(a.phase.mine)
  })

  test('only the Rummage chooser sees the target hand', () => {
    const state = findState((s) => s.phase.kind === 'choice' && effectOf(s.phase) === 'take-chosen')
    const phase = state.phase as ChoicePhase
    const chooser = phase.choices[0].seat
    const target = phase.played.target!
    const targetHand = state.seats.find((s) => s.id === target)!.hand

    const mine = viewFor(state, chooser)
    if (mine.phase.kind !== 'choice') throw new Error('Expected a choice view')
    const sorted = targetHand.slice().sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    expect(mine.phase.mine).toEqual({ count: 1, from: target, cards: sorted })
    expect(mine.phase.choices).toEqual([{ seat: chooser, count: 1, answered: false }])

    for (const seat of viewers(state).filter((v) => v !== chooser)) {
      const view = viewFor(state, seat)
      if (view.phase.kind !== 'choice') throw new Error('Expected a choice view')
      expect(view.phase.mine).toBeUndefined()
      const seen = idsIn(view)
      const visible = seat === target ? [] : targetHand.map((c) => c.id)
      expect(seen.filter((id) => visible.includes(id))).toEqual([])
    }
  })

  test('Shakedown givers see only their own pick, and nobody sees a pick already made', () => {
    const state = findState(
      (s) =>
        s.phase.kind === 'choice' &&
        effectOf(s.phase) === 'collect' &&
        s.phase.choices.filter((c) => !s.seats.find((x) => x.id === c.seat)!.away).length >= 3,
    )
    const phase = state.phase as ChoicePhase
    const receiver = phase.played.seat
    const here = phase.choices.filter((c) => !state.seats.find((x) => x.id === c.seat)!.away)
    const giver = here[0].seat
    const pickedId = handOf(state, giver)[0]
    const after = ok(applyAction(state, { type: 'choose', seat: giver, cardIds: [pickedId] }, T0))
    expect(after.phase.kind).toBe('choice')
    const afterPhase = after.phase as ChoicePhase

    const expected = afterPhase.choices.map((c) => ({
      seat: c.seat,
      count: 1,
      answered: c.seat === giver,
    }))
    for (const seat of viewers(after)) {
      const view = viewFor(after, seat)
      if (view.phase.kind !== 'choice') throw new Error('Expected a choice view')
      expect(view.phase.choices).toEqual(expected)
      const json = JSON.stringify(view)
      expect(json.includes(`"${pickedId}"`)).toBe(seat === giver)
      const open = afterPhase.choices.find((c) => c.seat === seat && !c.picked)
      if (open) {
        expect(view.phase.mine).toEqual({ count: 1, from: seat, cards: view.hand })
      } else {
        expect(view.phase.mine).toBeUndefined()
      }
    }
    expect(viewFor(after, receiver).hand).toEqual(after.seats.find((s) => s.id === receiver)!.hand)
  })

  test('a window shows the played card and every Alibi face up', () => {
    const state = findState((s) => s.phase.kind === 'window' && s.phase.alibis.length > 0)
    const phase = state.phase as Extract<Phase, { kind: 'window' }>
    for (const seat of viewers(state)) {
      expect(viewFor(state, seat).phase).toEqual({
        kind: 'window',
        played: phase.played,
        alibis: phase.alibis,
        deadline: phase.deadline,
      })
    }
  })

  test('a waiting Lie Low extra play is public', () => {
    const state = findState((s) => s.seats.some((x) => x.extraPlays > 0))
    const seat = state.seats.find((x) => x.extraPlays > 0)!
    for (const viewer of viewers(state)) {
      expect(viewFor(state, viewer).seats.find((x) => x.id === seat.id)!.extraPlays).toBe(
        seat.extraPlays,
      )
    }
  })

  test('a finished game shows the winners, whether or not it tied', () => {
    const ties = new Set<boolean>()
    for (const [players, seed] of GAMES) {
      let end: GameState | undefined
      for (const s of states(players, seed)) end = s
      if (end!.phase.kind !== 'over') throw new Error('Expected a finished game')
      ties.add(end!.phase.tie)
      for (const seat of viewers(end!)) {
        const view = viewFor(end!, seat)
        expect(view.phase).toEqual({
          kind: 'over',
          winners: end!.phase.winners,
          tie: end!.phase.tie,
        })
        expect(view.finishOrder).toEqual(end!.finishOrder)
      }
    }
    expect(ties.has(false)).toBe(true)
  })
})

function objectsIn(value: unknown, into = new Set<object>()): Set<object> {
  if (value && typeof value === 'object' && !into.has(value)) {
    into.add(value)
    Object.values(value).forEach((v) => objectsIn(v, into))
  }
  return into
}

describe('views are plain data', () => {
  const samples = [
    findState((s) => s.phase.kind === 'choice' && effectOf(s.phase) === 'take-chosen'),
    findState((s) => s.phase.kind === 'window' && s.phase.alibis.length > 0),
    findState((s) => s.phase.kind === 'over'),
  ]

  test('round-trip through JSON unchanged', () => {
    for (const state of samples) {
      for (const seat of viewers(state)) {
        const view = viewFor(state, seat)
        expect(JSON.parse(JSON.stringify(view))).toStrictEqual(view)
      }
    }
  })

  test('share no object with the state, so editing a view never changes the game', () => {
    for (const state of samples) {
      const snapshot = JSON.parse(JSON.stringify(state))
      const inState = objectsIn(state)
      for (const seat of viewers(state)) {
        const view = viewFor(state, seat)
        expect([...objectsIn(view)].filter((o) => inState.has(o))).toEqual([])
        view.hand?.forEach((c) => (c.kind = 'edited'))
        view.discard.forEach((c) => (c.id = 'edited'))
        view.log.forEach((e) => (e.at = -1))
        view.finishOrder.forEach((g) => g.push('edited'))
        if (view.phase.kind === 'choice') view.phase.mine?.cards.forEach((c) => (c.id = 'edited'))
        if (view.phase.kind === 'window') view.phase.played.card.kind = 'edited'
        if (view.phase.kind === 'over') view.phase.winners.push('edited')
      }
      expect(state).toEqual(snapshot)
    }
  })
})

test('a view holds only the agreed fields', () => {
  const state = findState((s) => s.phase.kind === 'choice')
  for (const seat of viewers(state)) {
    const view = viewFor(state, seat)
    expect(Object.keys(view).sort()).toEqual([
      'config',
      'discard',
      'drawCount',
      'finishOrder',
      'hand',
      'log',
      'phase',
      'seats',
      'turn',
      'you',
    ])
    expect(Object.keys(view.config).sort()).toEqual([
      'botDelayMs',
      'choiceMs',
      'turnMs',
      'windowMs',
    ])
    for (const s of view.seats) {
      expect(Object.keys(s).sort()).toEqual([
        'away',
        'cardCount',
        'extraPlays',
        'id',
        'out',
        'shielded',
      ])
    }
  }
})
