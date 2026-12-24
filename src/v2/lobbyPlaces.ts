import { MAX_SEATS } from '../join/joinText.ts'
import type { LobbySummary } from '../lobby/lobbyText.ts'

export function hereText({ seated }: LobbySummary): string {
  if (seated.length >= MAX_SEATS) return 'The table is full'
  return `${seated.length} of ${MAX_SEATS} ${seated.length === 1 ? 'is' : 'are'} here`
}

// Clockwise from your left, as v2.css names its places.
export const LOBBY_RING = ['left', 'left-up', 'up', 'right-up', 'right'] as const

type LobbyPlace = (typeof LOBBY_RING)[number]

// Where the others sit, in play order, spread as the game spreads them.
export function lobbyPlaces(others: number): readonly LobbyPlace[] {
  if (others <= 0) return []
  if (others === 1) return ['up']
  if (others === 2) return ['left-up', 'right-up']
  if (others === 3) return ['left', 'up', 'right']
  if (others === 4) return ['left', 'left-up', 'right-up', 'right']
  return LOBBY_RING
}
