import { MAX_SEATS } from '../join/joinText.ts'
import type { LobbySummary } from './lobbyText.ts'

export function hereText({ seated }: LobbySummary): string {
  if (seated.length >= MAX_SEATS) return 'The table is full'
  return `${seated.length} of ${MAX_SEATS} ${seated.length === 1 ? 'is' : 'are'} here`
}

// Clockwise from your left, as look.css names its places.
export const LOBBY_RING = ['left', 'left-up', 'up', 'right-up', 'right'] as const

export type LobbyPlace = 'you' | (typeof LOBBY_RING)[number]

// Where the i-th person to sit down shows to someone who sat down `mine`-th. The lobby's circle always
// has all its places, so it fills clockwise from the host and a newcomer moves nobody; only the game
// spreads its players evenly.
export function lobbyPlace(i: number, mine: number): LobbyPlace {
  const step = (((i - mine) % MAX_SEATS) + MAX_SEATS) % MAX_SEATS
  return step === 0 ? 'you' : LOBBY_RING[step - 1]
}
