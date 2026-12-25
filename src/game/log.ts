import type { GameState, LogEntry } from './types.js'

// A browser animates only what came since its last view, and keeps the lines it has shown itself.
// Anything older would sit in the room's row unread, and travel with every read of it.
export const LOG_KEEP = 20
export const LOG_MAX = 40

// Cuts where a turn starts: a line's wording only ever looks back as far as its own turn.
export function trimLog(state: GameState): GameState {
  if (state.logStart === undefined || state.log.length <= LOG_MAX) return state
  let cut = state.log.length - LOG_KEEP
  while (cut > 0 && state.log[cut].type !== 'turn') cut--
  if (cut === 0) return state
  return { ...state, log: state.log.slice(cut), logStart: state.logStart + cut }
}

// How many entries the game has logged so far, dropped ones too.
export function logEnd(game: { log: readonly LogEntry[]; logStart?: number }): number {
  return (game.logStart ?? 0) + game.log.length
}
