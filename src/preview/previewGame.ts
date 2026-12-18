import { CARD_DEFS } from '../game/index.js'
import type { Card, LogEntry, PlayedView, PlayerView } from '../game/index.js'

export const PREVIEW_NAMES = ['Wren', 'Magpie', 'Fox', 'Raven', 'Otter', 'Badger', 'Heron', 'Lynx']
const COUNTS = [7, 5, 8, 3, 6, 7, 0]
const KINDS = CARD_DEFS.map((def) => def.kind)

export interface PreviewGame {
  game: PlayerView
  names: Record<string, string>
  hostId: string
}

export type PreviewChoice = 'rummage' | 'give' | 'burn' | 'wait'

interface PreviewOptions {
  handSize?: number
  watching?: boolean
  window?: boolean
  choice?: PreviewChoice
}

export function previewGame(
  players: number,
  { handSize = KINDS.length, watching = false, window = false, choice }: PreviewOptions = {},
) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`)
  const hand: Card[] = Array.from({ length: handSize }, (_, i) => ({
    id: `c${i + 1}`,
    kind: KINDS[i % KINDS.length],
  }))
  const game: PlayerView = {
    you: watching ? null : 'p0',
    hand: watching ? null : hand,
    seats: ids.map((id, i) => ({
      id,
      cardCount: i === 0 ? hand.length : COUNTS[i - 1],
      out: i === 7,
      shielded: i === 3,
      away: i === 5,
      extraPlays: 0,
    })),
    discard: [
      { id: 'c90', kind: 'torch' },
      { id: 'c92', kind: 'alibi' },
      { id: 'c91', kind: 'snatch' },
      ...(window ? [card('c93', 'snatch'), card('c94', CANCEL_KIND)] : []),
      ...(choice ? [CHOICE_PLAYS[choice](ids).card] : []),
    ],
    drawCount: 23,
    turn: { seat: choice === 'rummage' ? 'p0' : 'p1', playsLeft: 1 },
    finishOrder: [],
    phase: { kind: 'play', deadline: 0 },
    log: players < 3 ? [] : previewLog(ids, window),
    config: { turnMs: 60_000, windowMs: 7_000, choiceMs: 15_000, botDelayMs: 1_500 },
  }
  if (window) game.phase = previewWindow(ids)
  if (choice) {
    game.phase = previewChoice(ids, choice, hand)
    const played = game.phase.played
    game.log.push({ at: 9, type: 'play', ...played })
  }
  const names = Object.fromEntries(ids.map((id, i) => [id, PREVIEW_NAMES[i]]))
  return { game, names, hostId: 'p2' } satisfies PreviewGame
}

const card = (id: string, kind: string): Card => ({ id, kind })
const CANCEL_KIND = CARD_DEFS.find((def) => def.effect.type === 'cancel')!.kind
export const PREVIEW_NOW = 1_000_000

function previewWindow(ids: string[]): PlayerView['phase'] {
  return {
    kind: 'window',
    played: { seat: ids[1], card: card('c93', 'snatch'), target: ids[0] },
    alibis: [{ seat: ids[2], card: card('c94', CANCEL_KIND) }],
    deadline: PREVIEW_NOW + 4_000,
  }
}

const CHOICE_PLAYS: Record<PreviewChoice, (ids: string[]) => PlayedView> = {
  rummage: (ids) => ({ seat: ids[0], card: card('c95', 'rummage'), target: ids[2] }),
  give: (ids) => ({ seat: ids[1], card: card('c95', 'shakedown') }),
  burn: (ids) => ({ seat: ids[1], card: card('c95', 'torch'), target: ids[0] }),
  wait: (ids) => ({ seat: ids[1], card: card('c95', 'torch'), target: ids[2] }),
}

function previewChoice(ids: string[], choice: PreviewChoice, hand: Card[]) {
  const played = CHOICE_PLAYS[choice](ids)
  const deadline = PREVIEW_NOW + 11_000
  const phase = { kind: 'choice' as const, played, deadline }
  const one = (seat: string, count: number, answered = false) => ({ seat, count, answered })
  switch (choice) {
    case 'rummage': {
      const cards = ['c41', 'c44', 'c47', 'c52', 'c58'].map((id, i) => card(id, KINDS[(i * 3) % 7]))
      return { ...phase, choices: [one(ids[0], 1)], mine: { count: 1, from: ids[2], cards } }
    }
    case 'give': {
      // Raven is shielded and Lynx is out, so neither gives; Fox has already picked.
      const givers = ids.filter((_, i) => i !== 1 && i !== 3 && i !== 7)
      const choices = givers.map((id) => one(id, 1, id === ids[2]))
      return { ...phase, choices, mine: { count: 1, from: ids[0], cards: hand } }
    }
    case 'burn':
      return { ...phase, choices: [one(ids[0], 3)], mine: { count: 3, from: ids[0], cards: hand } }
    case 'wait':
      return { ...phase, choices: [one(ids[2], 3)] }
  }
}

function previewLog(ids: string[], window: boolean): LogEntry[] {
  const [you, next, third] = ids
  const extra: LogEntry[] = window
    ? [
        { at: 7, type: 'play', seat: next, card: card('c93', 'snatch'), target: you },
        { at: 8, type: 'alibi', seat: third, card: card('c94', CANCEL_KIND) },
      ]
    : []
  return [
    { at: 0, type: 'play', seat: third, card: card('c90', 'torch'), target: next },
    { at: 1, type: 'alibi', seat: next, card: card('c92', 'alibi') },
    { at: 2, type: 'cancelled', seat: third, card: card('c90', 'torch') },
    { at: 3, type: 'turn', seat: you, drew: true },
    { at: 4, type: 'play', seat: you, card: card('c91', 'snatch'), target: third },
    { at: 5, type: 'took', seat: you, from: third, count: 2 },
    { at: 6, type: 'turn', seat: next, drew: true },
    ...extra,
  ]
}
