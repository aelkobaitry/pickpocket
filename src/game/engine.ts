import { cardDef, isCancelCard } from './cards.js'
import type { Card } from './deck.js'
import { dealGame } from './deck.js'
import { nextInt, pickSome, seedFrom } from './rng.js'
import type {
  Action,
  ActionResult,
  AlibiAction,
  Choice,
  ChooseAction,
  GameConfig,
  GameState,
  Phase,
  PlayAction,
  Played,
  Seat,
  SetAwayAction,
} from './types.js'
import { DEFAULT_GAME_CONFIG } from './types.js'

export function newGame(
  seatIds: readonly string[],
  seed: readonly number[],
  now: number,
  config: Partial<GameConfig> = {},
): GameState {
  if (seatIds.some((id) => id.length === 0) || new Set(seatIds).size !== seatIds.length) {
    throw new RangeError('Seat ids must be unique and non-empty')
  }
  const full: GameConfig = { ...DEFAULT_GAME_CONFIG, ...config }
  const [deal, afterDeal] = dealGame(seatIds.length, seedFrom(seed), full)
  const [first, rng] = nextInt(afterDeal, seatIds.length)
  const state: GameState = {
    config: full,
    seats: seatIds.map((id, i) => ({
      id,
      hand: deal.hands[i],
      out: false,
      shielded: false,
      extraPlays: 0,
      away: false,
    })),
    drawPile: deal.drawPile,
    discard: [],
    turn: { seat: first, playsLeft: 1 },
    phase: { kind: 'play', deadline: now },
    rng,
    log: [],
    finishOrder: [],
  }
  startTurn(state, first, now)
  return state
}

export function legalTargets(state: GameState, seatId: string): string[] {
  return legalTargetsAmong(state.seats, seatId)
}

// Takes a view's seats as well as the state's, so the table offers the targets the engine accepts.
export function legalTargetsAmong(
  seats: readonly Pick<Seat, 'id' | 'out' | 'shielded'>[],
  seatId: string,
): string[] {
  return seats.filter((s) => s.id !== seatId && !s.out && !s.shielded).map((s) => s.id)
}

export function applyAction(state: GameState, action: Action, now: number): ActionResult {
  const current = advance(state, now)
  switch (action.type) {
    case 'play':
      return play(current, action, now)
    case 'alibi':
      return alibi(current, action, now)
    case 'choose':
      return choose(current, action, now)
    case 'setAway':
      return setAway(current, action, now)
    default:
      return { ok: false, error: 'unknown-action' }
  }
}

export function advance(state: GameState, now: number): GameState {
  if (!isDue(state.phase, now)) return state
  const draft = draftOf(state)
  while (isDue(draft.phase, now)) {
    const phase = draft.phase
    if (phase.kind === 'play') {
      // A seat that let a whole turn run out is played fast until its player is heard from again.
      draft.seats[draft.turn.seat].away = true
      autoPlay(draft, phase.deadline)
    } else if (phase.kind === 'window') closeWindow(draft, phase, phase.deadline)
    else finishChoice(draft, phase, phase.deadline)
  }
  return draft
}

type WindowPhase = Extract<Phase, { kind: 'window' }>
type ChoicePhase = Extract<Phase, { kind: 'choice' }>

function isDue(phase: Phase, now: number): phase is Exclude<Phase, { kind: 'over' }> {
  return phase.kind !== 'over' && phase.deadline <= now
}

function play(state: GameState, action: PlayAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'play') return { ok: false, error: 'wrong-phase' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (state.seats[state.turn.seat] !== seat) return { ok: false, error: 'not-your-turn' }
  const card = seat.hand.find((c) => c.id === action.cardId)
  if (!card) return { ok: false, error: 'card-not-in-hand' }

  if (cardDef(card.kind).targeting === 'player') {
    const legal = legalTargets(state, seat.id)
    if (action.target === undefined) {
      if (legal.length > 0) return { ok: false, error: 'target-required' }
    } else if (!legal.includes(action.target)) {
      return { ok: false, error: 'illegal-target' }
    }
  } else if (action.target !== undefined) {
    return { ok: false, error: 'no-target-allowed' }
  }

  const draft = draftOf(state)
  playCard(draft, toPlayed(seat.id, card, action.target), now, false)
  return { ok: true, state: draft }
}

function alibi(state: GameState, action: AlibiAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'window') return { ok: false, error: 'wrong-phase' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (seat.out) return { ok: false, error: 'seat-out' }
  const card = seat.hand.find((c) => c.id === action.cardId)
  if (!card) return { ok: false, error: 'card-not-in-hand' }
  if (!isCancelCard(card.kind)) return { ok: false, error: 'not-a-cancel-card' }

  const draft = draftOf(state)
  const phase = draft.phase as WindowPhase
  const mover = seatById(draft, seat.id)
  mover.hand = mover.hand.filter((c) => c.id !== card.id)
  draft.discard.push(card)
  phase.alibis.push({ seat: seat.id, card })
  phase.deadline = now + draft.config.windowMs
  draft.log.push({ at: now, type: 'alibi', seat: seat.id, card })
  return { ok: true, state: draft }
}

function choose(state: GameState, action: ChooseAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'choice') return { ok: false, error: 'wrong-phase' }
  if (!state.seats.some((s) => s.id === action.seat)) return { ok: false, error: 'unknown-seat' }
  const index = state.phase.choices.findIndex((c) => c.seat === action.seat && !c.picked)
  if (index < 0) return { ok: false, error: 'not-your-choice' }
  const choice = state.phase.choices[index]
  const cardIds = action.cardIds
  if (!Array.isArray(cardIds) || cardIds.length !== choice.count) {
    return { ok: false, error: 'wrong-count' }
  }
  if (new Set(cardIds).size !== cardIds.length) return { ok: false, error: 'duplicate-card' }
  const from = sourceOf(state, choice).hand
  if (!cardIds.every((id) => from.some((c) => c.id === id))) {
    return { ok: false, error: 'card-not-in-hand' }
  }

  const draft = draftOf(state)
  const phase = draft.phase as ChoicePhase
  phase.choices[index].picked = cardIds.slice()
  if (waitsOnlyOnAway(draft, phase)) finishChoice(draft, phase, now)
  return { ok: true, state: draft }
}

function setAway(state: GameState, action: SetAwayAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (typeof action.away !== 'boolean') return { ok: false, error: 'unknown-action' }
  if (seat.away === action.away) return { ok: true, state }

  const draft = draftOf(state)
  seatById(draft, seat.id).away = action.away
  if (!action.away) return { ok: true, state: draft }
  const phase = draft.phase
  if (phase.kind === 'play' && draft.seats[draft.turn.seat].id === seat.id) {
    phase.deadline = Math.min(phase.deadline, now + draft.config.botDelayMs)
  } else if (
    phase.kind === 'choice' &&
    phase.choices.some((c) => c.seat === seat.id && !c.picked) &&
    waitsOnlyOnAway(draft, phase)
  ) {
    finishChoice(draft, phase, now)
  }
  return { ok: true, state: draft }
}

function waitsOnlyOnAway(state: GameState, phase: ChoicePhase): boolean {
  return phase.choices.filter((c) => !c.picked).every((c) => seatById(state, c.seat).away)
}

function autoPlay(draft: GameState, openedAt: number): void {
  const seat = draft.seats[draft.turn.seat]
  let index: number
  ;[index, draft.rng] = nextInt(draft.rng, seat.hand.length)
  const card = seat.hand[index]
  let target: string | undefined
  if (cardDef(card.kind).targeting === 'player') {
    const legal = legalTargets(draft, seat.id)
    if (legal.length > 0) {
      let pick: number
      ;[pick, draft.rng] = nextInt(draft.rng, legal.length)
      target = legal[pick]
    }
  }
  playCard(draft, toPlayed(seat.id, card, target), openedAt, true)
}

function playCard(draft: GameState, played: Played, openedAt: number, auto: boolean): void {
  const seat = seatById(draft, played.seat)
  seat.hand = seat.hand.filter((c) => c.id !== played.card.id)
  draft.discard.push(played.card)
  draft.log.push({
    at: openedAt,
    type: 'play',
    seat: played.seat,
    card: played.card,
    ...(played.target === undefined ? {} : { target: played.target }),
    ...(auto ? { auto } : {}),
  })
  // Every play opens the full window, so its timing never shows whether anyone holds an Alibi.
  draft.phase = { kind: 'window', played, alibis: [], deadline: openedAt + draft.config.windowMs }
}

function closeWindow(draft: GameState, phase: WindowPhase, at: number): void {
  const { played } = phase
  if (phase.alibis.length % 2 === 0) {
    resolvePlayed(draft, played, at)
    return
  }
  draft.log.push({ at, type: 'cancelled', seat: played.seat, card: played.card })
  afterResolution(draft, at)
}

function resolvePlayed(draft: GameState, played: Played, openedAt: number): void {
  const choices = resolveEffect(draft, played, openedAt)
  if (choices.length === 0) {
    afterResolution(draft, openedAt)
    return
  }
  const allAway = choices.every((c) => seatById(draft, c.seat).away)
  const length = allAway ? draft.config.botDelayMs : draft.config.choiceMs
  draft.phase = { kind: 'choice', played, choices, deadline: openedAt + length }
}

function resolveEffect(draft: GameState, played: Played, at: number): Choice[] {
  const effect = cardDef(played.card.kind).effect
  const player = seatById(draft, played.seat)
  const target = played.target === undefined ? undefined : seatById(draft, played.target)
  switch (effect.type) {
    case 'take-chosen': {
      if (!target || target.hand.length === 0) return []
      if (target.hand.length <= effect.count) {
        moveCards(draft, target, player, target.hand, at)
        return []
      }
      return [{ seat: player.id, pickFrom: { seat: target.id }, count: effect.count }]
    }
    case 'take-random': {
      if (!target || target.hand.length === 0) return []
      let taken: Card[]
      ;[taken, draft.rng] = pickSome(target.hand, effect.count, draft.rng)
      moveCards(draft, target, player, taken, at)
      return []
    }
    case 'collect': {
      const givers = draft.seats.filter(
        (s) => s !== player && !s.out && !s.shielded && s.hand.length > 0,
      )
      for (const giver of givers) {
        if (giver.hand.length <= effect.each) moveCards(draft, giver, player, giver.hand, at)
      }
      return givers
        .filter((s) => s.hand.length > 0)
        .map((s) => ({ seat: s.id, pickFrom: 'own-hand', count: effect.each }))
    }
    case 'burn-chosen': {
      if (!target || target.hand.length === 0) return []
      if (target.hand.length <= effect.count) {
        burnCards(draft, target, target.hand, at)
        return []
      }
      return [{ seat: target.id, pickFrom: 'own-hand', count: effect.count }]
    }
    case 'shield':
      player.shielded = true
      return []
    case 'extra-plays':
      player.extraPlays = effect.plays
      return []
    case 'cancel':
      return []
  }
}

function finishChoice(draft: GameState, phase: ChoicePhase, at: number): void {
  for (const choice of phase.choices) {
    if (choice.picked) continue
    let cards: Card[]
    ;[cards, draft.rng] = pickSome(sourceOf(draft, choice).hand, choice.count, draft.rng)
    choice.picked = cards.map((c) => c.id)
  }

  const { played } = phase
  const player = seatById(draft, played.seat)
  const effect = cardDef(played.card.kind).effect.type
  for (const choice of phase.choices) {
    const from = sourceOf(draft, choice)
    const picked = (choice.picked ?? []).map((id) => from.hand.find((c) => c.id === id)!)
    if (effect === 'burn-chosen') burnCards(draft, from, picked, at)
    else moveCards(draft, from, player, picked, at)
  }
  afterResolution(draft, at)
}

function sourceOf(state: GameState, choice: Choice): Seat {
  return seatById(state, choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat)
}

function moveCards(draft: GameState, from: Seat, to: Seat, cards: Card[], at: number): void {
  const ids = new Set(cards.map((c) => c.id))
  from.hand = from.hand.filter((c) => !ids.has(c.id))
  to.hand = [...to.hand, ...cards]
  draft.log.push({ at, type: 'took', seat: to.id, from: from.id, count: cards.length })
}

function burnCards(draft: GameState, seat: Seat, cards: Card[], at: number): void {
  const ids = new Set(cards.map((c) => c.id))
  seat.hand = seat.hand.filter((c) => !ids.has(c.id))
  draft.discard = [...draft.discard, ...cards]
  draft.log.push({ at, type: 'burned', seat: seat.id, cards: cards.slice() })
}

function afterResolution(draft: GameState, openedAt: number): void {
  const emptied = draft.seats.filter((s) => !s.out && s.hand.length === 0)
  if (emptied.length > 0) {
    for (const seat of emptied) seat.out = true
    const ids = emptied.map((s) => s.id)
    draft.finishOrder.push(ids)
    draft.log.push({ at: openedAt, type: 'out', seats: ids })
  }

  const left = draft.seats.filter((s) => !s.out)
  if (left.length <= 1) {
    const tie = left.length === 0
    const winners = tie ? draft.finishOrder[draft.finishOrder.length - 1] : [left[0].id]
    draft.phase = { kind: 'over', winners, tie }
    draft.log.push({ at: openedAt, type: 'over', winners, tie })
    return
  }

  const current = draft.seats[draft.turn.seat]
  if (!current.out && draft.turn.playsLeft > 1) {
    draft.turn = { seat: draft.turn.seat, playsLeft: draft.turn.playsLeft - 1 }
    draft.phase = { kind: 'play', deadline: openedAt + playLength(draft, current) }
    return
  }

  let next = draft.turn.seat
  do next = (next + 1) % draft.seats.length
  while (draft.seats[next].out)
  startTurn(draft, next, openedAt)
}

function startTurn(draft: GameState, index: number, openedAt: number): void {
  const seat = draft.seats[index]
  seat.shielded = false
  draft.turn = { seat: index, playsLeft: 1 + seat.extraPlays }
  seat.extraPlays = 0
  const drawn: Card | undefined = draft.drawPile[0]
  if (drawn) {
    draft.drawPile = draft.drawPile.slice(1)
    seat.hand = [...seat.hand, drawn]
  }
  draft.log.push({ at: openedAt, type: 'turn', seat: seat.id, drew: drawn !== undefined })
  draft.phase = { kind: 'play', deadline: openedAt + playLength(draft, seat) }
}

function toPlayed(seat: string, card: Card, target: string | undefined): Played {
  return target === undefined ? { seat, card } : { seat, card, target }
}

function playLength(state: GameState, seat: Seat): number {
  return seat.away ? state.config.botDelayMs : state.config.turnMs
}

function seatById(state: GameState, id: string): Seat {
  const seat = state.seats.find((s) => s.id === id)
  if (!seat) throw new Error(`Unknown seat: ${id}`)
  return seat
}

// Cards and log entries are shared with the input, so they must be replaced, never edited.
function draftOf(state: GameState): GameState {
  return {
    ...state,
    seats: state.seats.map((s) => ({ ...s, hand: s.hand.slice() })),
    drawPile: state.drawPile.slice(),
    discard: state.discard.slice(),
    turn: { ...state.turn },
    log: state.log.slice(),
    finishOrder: state.finishOrder.map((group) => group.slice()),
    phase: structuredClone(state.phase),
  }
}
