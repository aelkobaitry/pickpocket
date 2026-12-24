import { RARITIES } from './cards.js'
import type { Rarity } from './cards.js'
import type { Card } from './deck.js'
import { inIdOrder } from './deck.js'
import type {
  BlindChoice,
  CardChoice,
  Choice,
  GameState,
  LogEntry,
  Phase,
  Played,
  Seat,
} from './types.js'

export interface SeatView {
  id: string
  cardCount: number
  out: boolean
  shielded: boolean
  inFront: Card[]
  away: boolean
  skipNext: boolean
  // Extra turns due now plus those Tactical Planning has planned for the seat's next rotation.
  extraTurns: number
  noDraw: boolean
  turnPlays: number
}

export interface PlayedView {
  seat: string
  card: Card
  target?: string
  secondTarget?: string
  with?: Card
}

export interface StrikeView {
  seat: string
  target?: string
}

export interface ChoiceView {
  seat: string
  kind: 'cards' | 'rarity' | 'blind'
  count: number
  own: boolean
  answered: boolean
  // A face-down pick: whose hand, and whether the cards go to the discard pile.
  from?: string
  discard?: true
}

// One face-down pick: how many to take from a hand of `size` cards, never which cards.
export interface BlindPickView {
  from: string
  count: number
  size: number
}

export type MyChoiceView =
  | { kind: 'cards'; count: number; from: string; cards: Card[] }
  | { kind: 'rarity'; from: string; options: Rarity[] }
  | { kind: 'blind'; picks: BlindPickView[]; discard: boolean }

// kittyAt: when a kitty next moves, so browsers know to ask the server to play it.
export type PhaseView =
  | { kind: 'play'; deadline: number; kittyAt?: number; optional?: true }
  | {
      kind: 'window'
      played: PlayedView
      alibis: PlayedView[]
      deadline: number
      kittyAt?: number
    }
  | {
      kind: 'choice'
      played: PlayedView
      strike: StrikeView
      choices: ChoiceView[]
      mine?: MyChoiceView
      // Corpse Explosion's round, counted from 1.
      round?: number
      // Looting Spree's rarity pick after a pull that matched.
      again?: true
      deadline: number
      kittyAt?: number
    }
  | { kind: 'over'; winners: string[]; tie: boolean }

export interface PlayerView {
  you: string | null
  hand: Card[] | null
  seats: SeatView[]
  // Newest first. Public by the owner's ruling, though it lets anyone work out what Scavenge and
  // Raise Dead drew.
  discard: Card[]
  drawCount: number
  // bonusPlays: optional plays still to come after the one now due.
  turn: { seat: string; bonusPlays: number }
  finishOrder: string[][]
  phase: PhaseView
  log: LogEntry[]
  // How many older entries log no longer holds; left out when it holds them all.
  logStart?: number
  config: {
    turnMs: number
    windowMs: number
    choiceMs: number
    faceUpChoiceMs: number
    ownChoiceMs: number
    botDelayMs: number
  }
}

export function viewFor(state: GameState, seatId: string | null): PlayerView {
  const me = seatId === null ? undefined : state.seats.find((s) => s.id === seatId)
  if (seatId !== null && !me) throw new Error(`Unknown seat: ${seatId}`)
  const { turnMs, windowMs, choiceMs, faceUpChoiceMs, ownChoiceMs, botDelayMs } = state.config
  return {
    you: me ? me.id : null,
    hand: me ? cardsOf(me.hand) : null,
    seats: state.seats.map(seatView),
    discard: cardsOf(state.discard).reverse(),
    drawCount: state.drawPile.length,
    turn: { seat: state.seats[state.turn.seat].id, bonusPlays: state.turn.bonusPlays },
    finishOrder: state.finishOrder.map((group) => group.slice()),
    phase: phaseView(state, me),
    log: state.log.map((entry) => logView(entry, me?.id ?? null)),
    ...(state.logStart ? { logStart: state.logStart } : {}),
    config: { turnMs, windowMs, choiceMs, faceUpChoiceMs, ownChoiceMs, botDelayMs },
  }
}

function seatView(seat: Seat): SeatView {
  return {
    id: seat.id,
    cardCount: seat.hand.length,
    out: seat.out,
    shielded: seat.shielded,
    inFront: cardsOf(seat.inFront),
    away: seat.away,
    skipNext: !seat.out && seat.skipNext,
    extraTurns: seat.out ? 0 : seat.extraTurns + seat.plannedTurns,
    noDraw: seat.noDraw,
    turnPlays: seat.turnPlays,
  }
}

function phaseView(state: GameState, me: Seat | undefined): PhaseView {
  const phase: Phase = state.phase
  const kitty =
    phase.kind === 'over' || phase.kittyAt === undefined ? {} : { kittyAt: phase.kittyAt }
  switch (phase.kind) {
    case 'play':
      return {
        kind: 'play',
        deadline: phase.deadline,
        ...kitty,
        ...(phase.optional ? { optional: true as const } : {}),
      }
    case 'window':
      return {
        kind: 'window',
        played: playedView(phase.played),
        alibis: phase.alibis.map(playedView),
        deadline: phase.deadline,
        ...kitty,
      }
    case 'choice': {
      const open = me && phase.choices.find((c) => c.seat === me.id && c.picked === undefined)
      let mine: MyChoiceView | undefined
      if (open?.kind === 'cards') mine = myCards(state, open)
      else if (open?.kind === 'rarity') {
        mine = { kind: 'rarity', from: phase.strike.target!, options: RARITIES.slice() }
      } else if (open?.kind === 'blind') {
        const blinds = phase.choices.filter(
          (c): c is BlindChoice => c.kind === 'blind' && c.seat === me!.id && !c.picked,
        )
        mine = {
          kind: 'blind',
          picks: blinds.map((c) => blindPick(state, c)),
          discard: !!open.discard,
        }
      }
      return {
        kind: 'choice',
        played: playedView(phase.played),
        strike: {
          seat: phase.strike.player,
          ...(phase.strike.target === undefined ? {} : { target: phase.strike.target }),
        },
        choices: phase.choices.map(choiceView),
        ...(mine ? { mine } : {}),
        ...(phase.step?.kind === 'explode' ? { round: phase.step.round } : {}),
        ...(phase.step?.kind === 'pull' && phase.step.again ? { again: true as const } : {}),
        deadline: phase.deadline,
        ...kitty,
      }
    }
    case 'over':
      return { kind: 'over', winners: phase.winners.slice(), tie: phase.tie }
  }
}

function choiceView(choice: Choice): ChoiceView {
  const view: ChoiceView = {
    seat: choice.seat,
    kind: choice.kind,
    count: choice.kind === 'rarity' ? 1 : choice.count,
    own: choice.kind === 'cards' && choice.pickFrom === 'own-hand',
    answered: choice.picked !== undefined,
  }
  if (choice.kind === 'blind') {
    view.from = choice.from
    if (choice.discard) view.discard = true
  }
  return view
}

function blindPick(state: GameState, choice: BlindChoice): BlindPickView {
  const size = state.seats.find((s) => s.id === choice.from)!.hand.length
  return { from: choice.from, count: choice.count, size }
}

function myCards(state: GameState, choice: CardChoice): MyChoiceView {
  const from = choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat
  const source = state.seats.find((s) => s.id === from)!
  const cards = cardsOf(from === choice.seat ? source.hand : inIdOrder(source.hand))
  return { kind: 'cards', count: choice.count, from, cards }
}

function playedView(played: Played): PlayedView {
  const view: PlayedView = { seat: played.seat, card: cardOf(played.card) }
  if (played.target !== undefined) view.target = played.target
  if (played.secondTarget !== undefined) view.secondTarget = played.secondTarget
  if (played.with !== undefined) view.with = cardOf(played.with)
  return view
}

// Rebuilt field by field so a future private field on an entry never reaches a browser by default.
function logView(entry: LogEntry, me: string | null): LogEntry {
  switch (entry.type) {
    case 'turn':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        drew: entry.drew,
        ...(entry.extra ? { extra: true } : {}),
      }
    case 'play':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        card: cardOf(entry.card),
        ...(entry.target === undefined ? {} : { target: entry.target }),
        ...(entry.secondTarget === undefined ? {} : { secondTarget: entry.secondTarget }),
        ...(entry.with === undefined ? {} : { with: cardOf(entry.with) }),
        ...(entry.auto ? { auto: true } : {}),
      }
    case 'pass':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        ...(entry.auto ? { auto: true } : {}),
      }
    case 'alibi':
    case 'counter':
    case 'cancelled':
      return { at: entry.at, type: entry.type, seat: entry.seat, card: cardOf(entry.card) }
    case 'turned':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        ...(entry.target === undefined ? {} : { target: entry.target }),
        card: cardOf(entry.card),
      }
    case 'marked':
      return { at: entry.at, type: entry.type, seat: entry.seat, mark: entry.mark }
    case 'skipped':
      return { at: entry.at, type: entry.type, seat: entry.seat }
    case 'took':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        from: entry.from,
        count: entry.count,
        ...(entry.seat === me && entry.cards ? { cards: cardsOf(entry.cards) } : {}),
      }
    case 'drew':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        count: entry.count,
        ...(entry.seat === me && entry.cards ? { cards: cardsOf(entry.cards) } : {}),
      }
    case 'burned':
      return { at: entry.at, type: entry.type, seat: entry.seat, cards: cardsOf(entry.cards) }
    case 'explosion':
      return {
        at: entry.at,
        type: entry.type,
        seat: entry.seat,
        card: cardOf(entry.card),
        round: entry.round,
      }
    case 'out':
      return { at: entry.at, type: entry.type, seats: entry.seats.slice() }
    case 'over':
      return { at: entry.at, type: entry.type, winners: entry.winners.slice(), tie: entry.tie }
  }
}

function cardOf(card: Card): Card {
  return card.art
    ? { id: card.id, kind: card.kind, art: card.art }
    : { id: card.id, kind: card.kind }
}

function cardsOf(cards: readonly Card[]): Card[] {
  return cards.map(cardOf)
}
