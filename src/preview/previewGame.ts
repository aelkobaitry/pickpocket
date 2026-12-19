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

export interface PreviewOptions {
  handSize?: number
  watching?: boolean
  window?: boolean
  choice?: PreviewChoice
  // Cards held by the player after you, to show how a big hand fans out.
  nextCount?: number
}

export function previewGame(
  players: number,
  {
    handSize = KINDS.length,
    watching = false,
    window = false,
    choice,
    nextCount,
  }: PreviewOptions = {},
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
      cardCount:
        i === 0 ? hand.length : i === 1 && nextCount !== undefined ? nextCount : COUNTS[i - 1],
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

export type PreviewOver = 'lost' | 'tie' | 'host' | 'watch'

interface OverSetup {
  players: number
  counts: number[]
  finishOrder: string[][]
  winners: string[]
  tie: boolean
  host: string
  // Someone who joined after the game ended, seated for the next one.
  newcomer: boolean
}

const OVER: Record<PreviewOver, OverSetup> = {
  lost: {
    players: 4,
    counts: [0, 0, 3, 0],
    finishOrder: [['p1', 'p3'], ['p0']],
    winners: ['p2'],
    tie: false,
    host: 'p2',
    newcomer: false,
  },
  tie: {
    players: 4,
    counts: [0, 0, 0, 0],
    finishOrder: [['p3'], ['p1'], ['p0', 'p2']],
    winners: ['p0', 'p2'],
    tie: true,
    host: 'p2',
    newcomer: false,
  },
  host: {
    players: 4,
    counts: [2, 0, 0, 0],
    finishOrder: [['p2'], ['p1', 'p3']],
    winners: ['p0'],
    tie: false,
    host: 'p0',
    newcomer: true,
  },
  watch: {
    players: 8,
    counts: [0, 0, 0, 4, 0, 0, 0, 0],
    finishOrder: [['p0'], ['p5'], ['p1', 'p7'], ['p6'], ['p2'], ['p4']],
    winners: ['p3'],
    tie: false,
    host: 'p0',
    newcomer: false,
  },
}

export interface PreviewOverGame extends PreviewGame {
  people: { id: string; nickname: string; status: 'seated' | 'watching' }[]
  you: { id: string; nickname: string; status: 'seated' | 'watching' }
}

export function previewOver(variant: PreviewOver): PreviewOverGame {
  const setup = OVER[variant]
  const watching = variant === 'watch'
  const ids = Array.from({ length: setup.players }, (_, i) => `p${i}`)
  const names = Object.fromEntries(ids.map((id, i) => [id, PREVIEW_NAMES[i]]))
  const hand = Array.from({ length: setup.counts[0] }, (_, i) => card(`c${i + 1}`, KINDS[i]))
  const log: LogEntry[] = [
    ...setup.finishOrder.map((seats, i): LogEntry => ({ at: 20 + i, type: 'out', seats })),
    { at: 30, type: 'over', winners: setup.winners, tie: setup.tie },
  ]
  const game: PlayerView = {
    you: watching ? null : 'p0',
    hand: watching ? null : hand,
    seats: ids.map((id, i) => ({
      id,
      cardCount: setup.counts[i],
      out: setup.counts[i] === 0,
      shielded: false,
      away: false,
      extraPlays: 0,
    })),
    discard: [card('c90', 'torch'), card('c91', 'snatch'), card('c92', 'watchdog')],
    drawCount: 0,
    turn: { seat: ids[0], playsLeft: 1 },
    finishOrder: setup.finishOrder,
    phase: { kind: 'over', winners: setup.winners, tie: setup.tie },
    log,
    config: { turnMs: 60_000, windowMs: 7_000, choiceMs: 15_000, botDelayMs: 1_500 },
  }
  const people = ids.map((id) => ({ id, nickname: names[id], status: 'seated' as const }))
  if (setup.newcomer) people.push({ id: 'p8', nickname: 'Stoat', status: 'seated' })
  const you = watching
    ? { id: 'p9', nickname: 'Stoat', status: 'watching' as const }
    : { id: 'p0', nickname: names.p0, status: 'seated' as const }
  return { game, names, hostId: setup.host, people: watching ? [...people, you] : people, you }
}

export type PreviewSetup =
  | { kind: 'cards' }
  | { kind: 'table'; players: number; options: PreviewOptions }
  | { kind: 'over'; variant: PreviewOver }

const CHOICE_MODES: Partial<Record<string, PreviewChoice>> = {
  choice: 'rummage',
  rummage: 'rummage',
  give: 'give',
  burn: 'burn',
  'pick-wait': 'wait',
}

const OVER_MODES: Partial<Record<string, PreviewOver>> = {
  over: 'lost',
  'over-tie': 'tie',
  'over-host': 'host',
  'over-watch': 'watch',
}

export function previewSetup(mode: string): PreviewSetup {
  const table = (players: number, options: PreviewOptions = {}): PreviewSetup => ({
    kind: 'table',
    players,
    options,
  })
  if (mode === 'cards') return { kind: 'cards' }
  if (mode === 'hand') return table(4, { handSize: 20, nextCount: 16 })
  if (mode === 'huge') return table(4, { handSize: 45, nextCount: 30 })
  if (mode === 'watch') return table(8, { watching: true })
  if (mode === 'window') return table(4, { window: true })
  const over = OVER_MODES[mode]
  if (over) return { kind: 'over', variant: over }
  const choice = CHOICE_MODES[mode]
  if (choice) return table(4, { choice })
  return table(Math.min(8, Math.max(3, Number.parseInt(mode, 10) || 8)))
}

export function previewView(mode: string): PlayerView | null {
  const setup = previewSetup(mode)
  if (setup.kind === 'over') return previewOver(setup.variant).game
  if (setup.kind === 'table') return previewGame(setup.players, setup.options).game
  return null
}
