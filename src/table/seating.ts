import type { CSSProperties } from 'react'
import type { Card, PlayerView } from '../game/index.js'
import { effectName } from './cardLook.ts'

export interface SeatMarks {
  turn: boolean
  shielded: boolean
  away: boolean
  // Left the game: a bot plays the seat, so this replaces the away mark.
  left: boolean
  out: boolean
  you: boolean
  skipNext: boolean
  // No Retreat: no draws for the rest of the game.
  noDraw: boolean
  extraTurns: number
  // A bot the host added.
  kitty: boolean
}

export interface SeatInfo extends SeatMarks {
  id: string
  name: string
  count: number
  inFront: readonly Card[]
}

export interface Seating {
  // Your seat, or for someone not playing the first seat, so all six players fit around the table.
  bottom: SeatInfo | null
  // Clockwise from the seat after the bottom one.
  opponents: SeatInfo[]
  you: SeatInfo | null
  turn: SeatInfo | null
}

export interface SeatingInput {
  names: Readonly<Record<string, string>>
  left?: Iterable<string>
  // From the room: also covers heartbeat-stale players, whose seats the engine doesn't mark.
  away?: Iterable<string>
  kitties?: Iterable<string>
}

export function seatingFor(
  game: PlayerView,
  { names, left = [], away = [], kitties = [] }: SeatingInput,
): Seating {
  const leftIds = new Set(left)
  const awayIds = new Set(away)
  const kittyIds = new Set(kitties)
  const over = game.phase.kind === 'over'
  const seats: SeatInfo[] = game.seats.map((seat) => ({
    id: seat.id,
    name: names[seat.id] ?? 'Player',
    count: seat.cardCount,
    inFront: seat.inFront,
    turn: !over && seat.id === game.turn.seat,
    shielded: seat.shielded,
    away: seat.away || awayIds.has(seat.id),
    left: leftIds.has(seat.id),
    out: seat.out,
    you: seat.id === game.you,
    skipNext: seat.skipNext,
    noDraw: seat.noDraw,
    extraTurns: seat.extraTurns,
    kitty: kittyIds.has(seat.id),
  }))
  const start = Math.max(
    0,
    seats.findIndex((seat) => seat.you),
  )
  const clockwise = [...seats.slice(start), ...seats.slice(0, start)]
  return {
    bottom: clockwise[0] ?? null,
    opponents: clockwise.slice(1),
    you: seats.find((seat) => seat.you) ?? null,
    turn: seats.find((seat) => seat.turn) ?? null,
  }
}

export function turnText(game: PlayerView, seating: Seating): string {
  if (game.phase.kind === 'over') return 'Game over'
  const turn = seating.turn
  if (!turn) return ''
  if (!turn.you) return `${turn.name}’s turn`
  const { bonusPlays } = game.turn
  if (game.phase.kind === 'play' && game.phase.optional) {
    return bonusPlays > 0
      ? `Your turn · up to ${bonusPlays + 1} more plays`
      : 'Your turn · one more play'
  }
  return bonusPlays > 0 ? `Your turn · up to ${bonusPlays + 1} plays` : 'Your turn'
}

// Shown as the cat by the name rather than in the line of marks.
export const KITTY_TAG = 'Kitty'

// Shown as its own gold badge rather than in the line of marks.
export function shieldTag(): string {
  return effectName('shield') ?? 'Shielded'
}

export function seatTags(marks: Partial<SeatMarks>): string[] {
  return [
    marks.kitty && KITTY_TAG,
    marks.turn && (marks.you ? 'Your turn' : 'Their turn'),
    marks.you && 'You',
    marks.shielded && shieldTag(),
    marks.noDraw && (effectName('no-retreat') ?? 'No draws'),
    marks.skipNext && 'Skips turn',
    !!marks.extraTurns && (marks.extraTurns > 1 ? `${marks.extraTurns} extra turns` : 'Extra turn'),
    marks.left ? 'Left' : marks.away && 'Away',
    marks.out && 'Out',
  ].filter((tag): tag is string => !!tag)
}

export type RingSide = 'left' | 'top' | 'right'

export interface RingPlace {
  side: RingSide
  // How far along its side the seat sits: top to bottom on the left and right, left to right on top.
  at: number
}

// Spots evenly around a circle with you at the bottom, in play order clockwise from your left.
export function ringPlaces(opponents: number): RingPlace[] {
  return Array.from({ length: opponents }, (_, i) => {
    const angle = (2 * Math.PI * (i + 1)) / (opponents + 1)
    // Rounded so a seat exactly on a corner (135° or 225°) lands the same way everywhere.
    const degrees = round((angle * 180) / Math.PI)
    if (degrees < 135) return { side: 'left', at: round((1 + Math.cos(angle)) / 2) }
    if (degrees > 225) return { side: 'right', at: round((1 + Math.cos(angle)) / 2) }
    return { side: 'top', at: round((1 - Math.sin(angle)) / 2) }
  })
}

// Which way the piles lie from a seat, so the cards it lays down go on that side of its fan.
export function towardPiles({ side, at }: RingPlace): 'left' | 'right' {
  if (side === 'left') return 'right'
  if (side === 'right') return 'left'
  return at > 0.5 ? 'left' : 'right'
}

// table.css sizes the room for cards in front by their count.
export function frontCount(cards: readonly Card[]): CSSProperties | undefined {
  return cards.length > 0 ? ({ '--front-n': cards.length } as CSSProperties) : undefined
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000
}
