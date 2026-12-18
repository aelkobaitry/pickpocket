import type { Card } from './deck.js'
import type { Choice, GameState, LogEntry, Phase, Played, Seat } from './types.js'

export interface SeatView {
  id: string
  cardCount: number
  out: boolean
  shielded: boolean
  away: boolean
  // Public because Lie Low is played face up and its resolution is logged.
  extraPlays: number
}

export interface PlayedView {
  seat: string
  card: Card
  target?: string
}

export interface ChoiceView {
  seat: string
  count: number
  answered: boolean
}

export interface MyChoiceView {
  count: number
  from: string
  cards: Card[]
}

export type PhaseView =
  | { kind: 'play'; deadline: number }
  | { kind: 'window'; played: PlayedView; alibis: PlayedView[]; deadline: number }
  | {
      kind: 'choice'
      played: PlayedView
      choices: ChoiceView[]
      mine?: MyChoiceView
      deadline: number
    }
  | { kind: 'over'; winners: string[]; tie: boolean }

export interface PlayerView {
  you: string | null
  hand: Card[] | null
  seats: SeatView[]
  discard: Card[]
  drawCount: number
  turn: { seat: string; playsLeft: number }
  finishOrder: string[][]
  phase: PhaseView
  log: LogEntry[]
  config: { turnMs: number; windowMs: number; choiceMs: number; botDelayMs: number }
}

export function viewFor(state: GameState, seatId: string | null): PlayerView {
  const me = seatId === null ? undefined : state.seats.find((s) => s.id === seatId)
  if (seatId !== null && !me) throw new Error(`Unknown seat: ${seatId}`)
  const { turnMs, windowMs, choiceMs, botDelayMs } = state.config
  return {
    you: me ? me.id : null,
    hand: me ? cardsOf(me.hand) : null,
    seats: state.seats.map(seatView),
    discard: cardsOf(state.discard),
    drawCount: state.drawPile.length,
    turn: { seat: state.seats[state.turn.seat].id, playsLeft: state.turn.playsLeft },
    finishOrder: state.finishOrder.map((group) => group.slice()),
    phase: phaseView(state, me),
    log: state.log.map(logView),
    config: { turnMs, windowMs, choiceMs, botDelayMs },
  }
}

function seatView(seat: Seat): SeatView {
  return {
    id: seat.id,
    cardCount: seat.hand.length,
    out: seat.out,
    shielded: seat.shielded,
    away: seat.away,
    extraPlays: seat.extraPlays,
  }
}

function phaseView(state: GameState, me: Seat | undefined): PhaseView {
  const phase: Phase = state.phase
  switch (phase.kind) {
    case 'play':
      return { kind: 'play', deadline: phase.deadline }
    case 'window':
      return {
        kind: 'window',
        played: playedView(phase.played),
        alibis: phase.alibis.map(playedView),
        deadline: phase.deadline,
      }
    case 'choice': {
      const open = me && phase.choices.find((c) => c.seat === me.id && !c.picked)
      return {
        kind: 'choice',
        played: playedView(phase.played),
        choices: phase.choices.map((c) => ({ seat: c.seat, count: c.count, answered: !!c.picked })),
        ...(open ? { mine: myChoice(state, open) } : {}),
        deadline: phase.deadline,
      }
    }
    case 'over':
      return { kind: 'over', winners: phase.winners.slice(), tie: phase.tie }
  }
}

function myChoice(state: GameState, choice: Choice): MyChoiceView {
  const from = choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat
  const source = state.seats.find((s) => s.id === from)!
  const cards = cardsOf(source.hand)
  // Another seat's hand is in arrival order, which would reveal its draws and earlier picks.
  if (from !== choice.seat) cards.sort((a, b) => byId(a.id, b.id))
  return { count: choice.count, from, cards }
}

function byId(a: string, b: string): number {
  return Number(a.slice(1)) - Number(b.slice(1)) || a.localeCompare(b)
}

function playedView(played: Played): PlayedView {
  const view: PlayedView = { seat: played.seat, card: cardOf(played.card) }
  if (played.target !== undefined) view.target = played.target
  return view
}

// Rebuilt field by field so a future private field on an entry never reaches a browser by default.
function logView(entry: LogEntry): LogEntry {
  switch (entry.type) {
    case 'turn':
      return { at: entry.at, type: entry.type, seat: entry.seat, drew: entry.drew }
    case 'play':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        card: cardOf(entry.card),
        ...(entry.target === undefined ? {} : { target: entry.target }),
        ...(entry.auto ? { auto: true } : {}),
      }
    case 'alibi':
    case 'cancelled':
      return { at: entry.at, type: entry.type, seat: entry.seat, card: cardOf(entry.card) }
    case 'took':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        from: entry.from,
        count: entry.count,
      }
    case 'burned':
      return { at: entry.at, type: entry.type, seat: entry.seat, cards: cardsOf(entry.cards) }
    case 'out':
      return { at: entry.at, type: entry.type, seats: entry.seats.slice() }
    case 'over':
      return { at: entry.at, type: entry.type, winners: entry.winners.slice(), tie: entry.tie }
  }
}

function cardOf(card: Card): Card {
  return { id: card.id, kind: card.kind }
}

function cardsOf(cards: readonly Card[]): Card[] {
  return cards.map(cardOf)
}
