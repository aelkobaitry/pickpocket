import type { Card, DeckConfig } from './deck.js'
import { DEFAULT_DECK_CONFIG } from './deck.js'
import type { RngState } from './rng.js'

export interface GameConfig extends DeckConfig {
  turnMs: number
  windowMs: number
  choiceMs: number
  botDelayMs: number
}

export const DEFAULT_GAME_CONFIG: GameConfig = {
  ...DEFAULT_DECK_CONFIG,
  turnMs: 60_000,
  windowMs: 7_000,
  choiceMs: 15_000,
  botDelayMs: 1_500,
}

export interface Seat {
  id: string
  hand: Card[]
  out: boolean
  shielded: boolean
  extraPlays: number
  away: boolean
}

export interface Played {
  seat: string
  card: Card
  target?: string
}

export interface Choice {
  seat: string
  pickFrom: 'own-hand' | { seat: string }
  count: number
  picked?: string[]
}

export type Phase =
  | { kind: 'play'; deadline: number }
  | { kind: 'window'; played: Played; alibis: Played[]; deadline: number }
  | { kind: 'choice'; played: Played; choices: Choice[]; deadline: number }
  | { kind: 'over'; winners: string[]; tie: boolean }

// Public facts only: a card that moved between hands is never named here.
export type LogEntry = { at: number } & (
  | { type: 'turn'; seat: string; drew: boolean }
  | { type: 'play'; seat: string; card: Card; target?: string; auto?: boolean }
  | { type: 'alibi'; seat: string; card: Card }
  | { type: 'cancelled'; seat: string; card: Card }
  | { type: 'took'; seat: string; from: string; count: number }
  | { type: 'burned'; seat: string; cards: Card[] }
  | { type: 'out'; seats: string[] }
  | { type: 'over'; winners: string[]; tie: boolean }
)

export interface GameState {
  config: GameConfig
  seats: Seat[]
  drawPile: Card[]
  discard: Card[]
  turn: { seat: number; playsLeft: number }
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
}

export interface ChooseAction {
  type: 'choose'
  seat: string
  cardIds: string[]
}

export interface AlibiAction {
  type: 'alibi'
  seat: string
  cardId: string
}

export interface SetAwayAction {
  type: 'setAway'
  seat: string
  away: boolean
}

export type Action = PlayAction | AlibiAction | ChooseAction | SetAwayAction

export type EngineError =
  | 'game-over'
  | 'wrong-phase'
  | 'unknown-seat'
  | 'not-your-turn'
  | 'seat-out'
  | 'card-not-in-hand'
  | 'not-a-cancel-card'
  | 'target-required'
  | 'illegal-target'
  | 'no-target-allowed'
  | 'not-your-choice'
  | 'wrong-count'
  | 'duplicate-card'
  | 'unknown-action'

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: EngineError }
