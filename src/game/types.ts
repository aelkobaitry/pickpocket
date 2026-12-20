import type { Rarity } from './cards.js'
import type { Card, DeckConfig } from './deck.js'
import { DEFAULT_DECK_CONFIG } from './deck.js'
import type { RngState } from './rng.js'

export interface GameConfig extends DeckConfig {
  turnMs: number
  // Each seat's first turn of the game, so a new player can read their cards.
  firstTurnMs: number
  windowMs: number
  choiceMs: number
  // A pick from your own hand, such as which card to give up, is worth thinking over.
  ownChoiceMs: number
  botDelayMs: number
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  ...DEFAULT_DECK_CONFIG,
  turnMs: 60_000,
  firstTurnMs: 120_000,
  windowMs: 7_000,
  choiceMs: 15_000,
  ownChoiceMs: 60_000,
  botDelayMs: 1_500,
}

// Bumped when a stored game can no longer be read by this code, so the server clears it.
export const RULES = 5

export interface Seat {
  id: string
  hand: Card[]
  out: boolean
  shielded: boolean
  // Face up in front of the seat, out of the discard pile: a Giant Shield while it protects them.
  inFront: Card[]
  away: boolean
  skipNext: boolean
  extraTurns: number
  // Tactical Planning: added to extraTurns when this seat's next turn in rotation starts or is skipped.
  plannedTurns: number
  // Set when this seat's first turn ends; a skipped turn never started, so it doesn't count.
  firstTurnOver: boolean
  noDraw: boolean
  // Plays each turn allows; only the first is required.
  turnPlays: number
}

export interface Played {
  seat: string
  card: Card
  target?: string
  // The player to discard from, on a card that takes two players.
  secondTarget?: string
  // A Dual Wield played with the card, as one play.
  with?: Card
}

// Who a card's effect is for and who it hits, once any Counterattack has turned it.
export interface Strike {
  player: string
  target?: string
  // Gone once turned: a turned card hits only its new target.
  secondTarget?: string
  turned: boolean
}

export interface CardChoice {
  kind: 'cards'
  seat: string
  pickFrom: 'own-hand' | { seat: string }
  count: number
  picked?: string[]
  // The picked cards go to the discard pile instead of to the strike's player.
  discard?: true
}

export interface RarityChoice {
  kind: 'rarity'
  seat: string
  picked?: Rarity
}

export type Choice = CardChoice | RarityChoice

export type Phase =
  | { kind: 'play'; deadline: number; optional?: true }
  | { kind: 'window'; played: Played; alibis: Played[]; deadline: number }
  | {
      kind: 'choice'
      played: Played
      strike: Strike
      // Strikes still to run after this one.
      repeats: number
      choices: Choice[]
      deadline: number
    }
  | { kind: 'over'; winners: string[]; tie: boolean }

// The cards on took and drew are private to the seat that got them; view.ts drops them for others.
export type LogEntry = { at: number } & (
  | { type: 'turn'; seat: string; drew: boolean; extra?: boolean }
  | {
      type: 'play'
      seat: string
      card: Card
      target?: string
      secondTarget?: string
      with?: Card
      auto?: boolean
    }
  | { type: 'pass'; seat: string; auto?: boolean }
  | { type: 'alibi'; seat: string; card: Card }
  | { type: 'counter'; seat: string; card: Card }
  | { type: 'turned'; seat: string; target?: string; card: Card }
  | { type: 'marked'; seat: string; mark: SeatMark }
  | { type: 'skipped'; seat: string }
  | { type: 'cancelled'; seat: string; card: Card }
  | { type: 'took'; seat: string; from: string; count: number; cards?: Card[] }
  | { type: 'drew'; seat: string; count: number; cards?: Card[] }
  | { type: 'burned'; seat: string; cards: Card[] }
  | { type: 'out'; seats: string[] }
  | { type: 'over'; winners: string[]; tie: boolean }
)

export type SeatMark = 'skip' | 'extra-turn' | 'no-retreat'

export interface GameState {
  rules: typeof RULES
  config: GameConfig
  seats: Seat[]
  drawPile: Card[]
  discard: Card[]
  // bonusPlays: optional plays still to come after the one now due; endTurn skips them.
  turn: { seat: number; bonusPlays: number }
  phase: Phase
  rng: RngState
  log: LogEntry[]
  finishOrder: string[][]
}

export interface PlayAction {
  type: 'play'
  seat: string
  cardId: string
  target?: string
  secondTarget?: string
  // A Dual Wield from the same hand, played with cardId.
  with?: string
}

export interface EndTurnAction {
  type: 'endTurn'
  seat: string
}

export interface ChooseAction {
  type: 'choose'
  seat: string
  cardIds: string[]
}

export interface PickRarityAction {
  type: 'pickRarity'
  seat: string
  rarity: Rarity
}

export interface AlibiAction {
  type: 'alibi'
  seat: string
  cardId: string
}

export interface CounterAction {
  type: 'counter'
  seat: string
  cardId: string
}

export interface SetAwayAction {
  type: 'setAway'
  seat: string
  away: boolean
}

// Puts the seat's hand in this order; allowed any time the game runs, and never logged.
export interface ArrangeAction {
  type: 'arrange'
  seat: string
  order: string[]
}

export type Action =
  | PlayAction
  | EndTurnAction
  | AlibiAction
  | CounterAction
  | ChooseAction
  | PickRarityAction
  | SetAwayAction
  | ArrangeAction

export type EngineError =
  | 'game-over'
  | 'wrong-phase'
  | 'unknown-seat'
  | 'not-your-turn'
  | 'must-play'
  | 'seat-out'
  | 'card-not-in-hand'
  | 'not-a-cancel-card'
  | 'not-a-counter-card'
  | 'not-a-double-card'
  | 'bad-partner'
  | 'not-targeted'
  | 'target-required'
  | 'illegal-target'
  | 'no-target-allowed'
  | 'not-your-choice'
  | 'wrong-count'
  | 'duplicate-card'
  | 'bad-rarity'
  | 'bad-order'
  | 'unknown-action'

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: EngineError }
