import { cardDef } from './cards'
import type { Card } from './deck'
import { dealGame } from './deck'
import { nextInt, seedFrom } from './rng'
import type { Action, ActionResult, GameConfig, GameState, PlayAction, Played, Seat } from './types'
import { DEFAULT_GAME_CONFIG } from './types'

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
  return state.seats.filter((s) => s.id !== seatId && !s.out && !s.shielded).map((s) => s.id)
}

export function applyAction(state: GameState, action: Action, now: number): ActionResult {
  const current = advance(state, now)
  switch (action.type) {
    case 'play':
      return play(current, action, now)
    default:
      return { ok: false, error: 'unknown-action' }
  }
}

export function advance(state: GameState, now: number): GameState {
  if (state.phase.kind !== 'play' || state.phase.deadline > now) return state
  const draft = draftOf(state)
  while (draft.phase.kind === 'play' && draft.phase.deadline <= now) {
    autoPlay(draft, draft.phase.deadline)
  }
  return draft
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
  // The Alibi window (T-08) goes here, between the play and its resolution.
  resolvePlayed(draft, played, openedAt)
}

function resolvePlayed(draft: GameState, played: Played, openedAt: number): void {
  resolveEffect(draft, played)
  afterResolution(draft, openedAt)
}

// Card effects arrive in T-07; until then every card resolves with no effect.
function resolveEffect(_draft: GameState, played: Played): void {
  switch (cardDef(played.card.kind).effect.type) {
    case 'take-chosen':
    case 'take-random':
    case 'collect':
    case 'burn-chosen':
    case 'shield':
    case 'extra-plays':
    case 'cancel':
      return
  }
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
