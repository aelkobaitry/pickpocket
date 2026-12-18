import { CARD_DEFS, isCancelCard, legalTargetsAmong, needsTarget } from '../game/index.js'
import type { Card, LogEntry, PhaseView, PlayerView } from '../game/index.js'
import { ApiError } from '../live/index.js'
import type { ClientAction } from '../live/index.js'
import { cardLook, plural } from '../table/index.ts'

type Names = Readonly<Record<string, string>>

export type PlayStart =
  | { kind: 'send'; action: ClientAction }
  | { kind: 'pick'; cardId: string; cardKind: string; targets: string[] }
  | { kind: 'no-target'; cardId: string; cardKind: string }

export function canPlay(game: PlayerView): boolean {
  const me = game.seats.find((seat) => seat.id === game.you)
  return (
    game.phase.kind === 'play' &&
    me !== undefined &&
    !me.out &&
    game.turn.seat === me.id &&
    (game.hand?.length ?? 0) > 0
  )
}

export function startPlay(game: PlayerView, cardId: string): PlayStart | null {
  if (!canPlay(game)) return null
  const card = game.hand?.find((c) => c.id === cardId)
  if (!card) return null
  if (!needsTarget(card.kind)) return { kind: 'send', action: { type: 'play', cardId } }
  const targets = legalTargetsAmong(game.seats, game.you!)
  if (targets.length === 0) return { kind: 'no-target', cardId, cardKind: card.kind }
  return { kind: 'pick', cardId, cardKind: card.kind, targets }
}

const ENGINE_ERRORS: Record<string, string> = {
  'wrong-phase': 'You can’t play a card right now.',
  'not-your-turn': 'It’s not your turn any more.',
  'card-not-in-hand': 'That card isn’t in your hand any more.',
  'illegal-target': 'That player can’t be targeted now. Pick someone else.',
  'target-required': 'That card needs a player. Pick one.',
  'no-target-allowed': 'That card doesn’t take a player.',
  'game-over': 'The game is over.',
  'seat-out': 'You’re out of this game.',
}

export function playErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) {
      return ENGINE_ERRORS[error.code] ?? 'That move isn’t allowed right now.'
    }
    if (error.status === 403) return 'You’re not playing in this game.'
    if (error.status === 401) return 'The table no longer knows this browser.'
    if (error.status === 503) return 'The table is busy. Try that card again.'
    return 'Something went wrong at the table. Try that card again.'
  }
  return 'Couldn’t play: the table can’t be reached. Check your connection and try again.'
}

export interface TurnClock {
  state: 'running' | 'paused' | 'none'
  seconds: number
  urgent: boolean
}

export const URGENT_SECONDS = 10

// The turn timer runs only while a card is awaited; windows and choices pause it.
export function turnClock(phase: PhaseView, now: number): TurnClock {
  if (phase.kind === 'play') {
    const seconds = Math.max(0, Math.ceil((phase.deadline - now) / 1000))
    return { state: 'running', seconds, urgent: seconds <= URGENT_SECONDS }
  }
  if (phase.kind === 'over') return { state: 'none', seconds: 0, urgent: false }
  return { state: 'paused', seconds: 0, urgent: false }
}

export function clockText(clock: TurnClock): string {
  if (clock.state === 'paused') return 'Paused'
  if (clock.state === 'none') return ''
  const minutes = Math.floor(clock.seconds / 60)
  const seconds = clock.seconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

// Said by screen readers only when it changes, so it speaks twice a turn instead of every second.
export function clockAnnouncement(clock: TurnClock, yourTurn: boolean): string {
  if (!yourTurn || clock.state !== 'running') return ''
  if (clock.seconds <= URGENT_SECONDS) return `${URGENT_SECONDS} seconds left to play`
  if (clock.seconds <= 30) return '30 seconds left to play'
  return ''
}

function nameOf(game: PlayerView, names: Names, id: string, start = false): string {
  if (id === game.you) return start ? 'You' : 'you'
  return names[id] ?? 'Player'
}

function possessive(game: PlayerView, names: Names, id: string): string {
  return id === game.you ? 'Your' : `${names[id] ?? 'Player'}’s`
}

function listOf(parts: string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

function seatList(game: PlayerView, names: Names, ids: readonly string[]): string {
  const ordered = [...ids].sort((a, b) => Number(b === game.you) - Number(a === game.you))
  return listOf(ordered.map((id, i) => nameOf(game, names, id, i === 0)))
}

const cardName = (kind: string) => cardLook(kind).name

export const CANCEL_NAME = CARD_DEFS.find((def) => isCancelCard(def.kind))?.name ?? 'cancel card'

export function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`
}

export function waitingText(game: PlayerView, names: Names): string {
  const phase = game.phase
  const who = (id: string) => nameOf(game, names, id)
  switch (phase.kind) {
    case 'play': {
      if (game.turn.seat !== game.you) return `Waiting for ${who(game.turn.seat)} to play a card…`
      const left = game.turn.playsLeft
      return left > 1 ? `Your turn: play a card. ${left} plays left.` : 'Your turn: play a card.'
    }
    case 'window': {
      const { played } = phase
      const at = played.target === undefined ? '' : ` at ${who(played.target)}`
      const by = nameOf(game, names, played.seat, true)
      return `${by} played ${cardName(played.card.kind)}${at}. Waiting to see if anyone plays ${article(CANCEL_NAME)}…`
    }
    case 'choice': {
      const open = phase.choices.filter((c) => !c.answered)
      if (open.length === 0) return 'Waiting for the cards to move…'
      if (open.length === 1) {
        return `Waiting for ${who(open[0].seat)} to pick ${plural(open[0].count)}…`
      }
      return `Waiting for ${listOf(open.map((c) => who(c.seat)))} to pick cards…`
    }
    case 'over':
      return ''
  }
}

export interface LogLine {
  key: string
  text: string
}

export function logText(
  game: PlayerView,
  names: Names,
  entry: LogEntry,
  index = game.log.indexOf(entry),
): string | null {
  const who = (id: string, start = false) => nameOf(game, names, id, start)
  switch (entry.type) {
    case 'turn':
      return null
    case 'play': {
      const card = cardName(entry.card.kind)
      const at = entry.target === undefined ? '' : ` at ${who(entry.target)}`
      const none = entry.target === undefined && needsTarget(entry.card.kind)
      const auto = entry.auto ? ' when time ran out' : ''
      const text = `${who(entry.seat, true)} played ${card}${at}${auto}.`
      return none ? `${text} Nobody could be targeted.` : text
    }
    case 'alibi': {
      const text = `${who(entry.seat, true)} played ${cardName(entry.card.kind)}`
      const before = cancelledBy(game.log, index)
      if (!before) return `${text}.`
      return `${text} to cancel ${whose(game, names, before.seat)} ${cardName(before.card.kind)}.`
    }
    case 'cancelled':
      return `${possessive(game, names, entry.seat)} ${cardName(entry.card.kind)} was cancelled.`
    case 'took':
      return `${who(entry.seat, true)} took ${plural(entry.count)} from ${who(entry.from)}.`
    case 'burned': {
      const n = entry.cards.length
      const whose = entry.seat === game.you ? 'your' : `${names[entry.seat] ?? 'Player'}’s`
      return `${n} of ${whose} cards ${n === 1 ? 'was' : 'were'} burned.`
    }
    case 'out': {
      const one = entry.seats.length === 1
      if (one && entry.seats[0] === game.you) return 'You’re out of cards.'
      return `${seatList(game, names, entry.seats)} ${one ? 'is' : 'are'} out of cards.`
    }
    case 'over':
      if (entry.tie) return `${seatList(game, names, entry.winners)} tied.`
      return `${seatList(game, names, entry.winners)} won the game.`
  }
}

export const LOG_LINES = 6

export function logLines(game: PlayerView, names: Names, max = LOG_LINES): LogLine[] {
  const lines: LogLine[] = []
  for (let i = game.log.length - 1; i >= 0 && lines.length < max; i--) {
    const text = logText(game, names, game.log[i], i)
    if (text !== null) lines.push({ key: String(i), text })
  }
  return lines
}

// An Alibi cancels the card or Alibi logged just before it in the same window.
function cancelledBy(log: readonly LogEntry[], index: number) {
  const entry = log[index - 1]
  return entry?.type === 'play' || entry?.type === 'alibi' ? entry : undefined
}

function whose(game: PlayerView, names: Names, id: string, start = false): string {
  if (id === game.you) return start ? 'Your' : 'your'
  return `${names[id] ?? 'Player'}’s`
}

export function isCancelKind(kind: string): boolean {
  return cardLook(kind).effect === 'cancel'
}

// The cancel cards you could play right now: only in a window, only while you're still in.
export function cancelCards(game: PlayerView): Card[] {
  if (game.phase.kind !== 'window') return []
  const me = game.seats.find((seat) => seat.id === game.you)
  if (!me || me.out) return []
  return (game.hand ?? []).filter((card) => isCancelKind(card.kind))
}

export interface WindowSummary {
  played: string
  stack: string
  stands: boolean
  alibis: number
  count: string
  // What one more cancel card would cancel, such as "Fox’s Snatch".
  aim: string
}

export function windowSummary(game: PlayerView, names: Names): WindowSummary | null {
  const phase = game.phase
  if (phase.kind !== 'window') return null
  const { played, alibis } = phase
  const card = cardName(played.card.kind)
  const at = played.target === undefined ? '' : ` at ${nameOf(game, names, played.target)}`
  const none =
    played.target === undefined && needsTarget(played.card.kind) ? ' Nobody could be targeted.' : ''
  const any = `Anyone holding ${article(CANCEL_NAME)}`
  const n = alibis.length
  const last = alibis.at(-1)
  const stands = n % 2 === 0
  let stack: string
  if (!last) stack = `No ${CANCEL_NAME} yet. ${any} can cancel it.`
  else if (!stands) {
    stack = `Cancelled by ${whose(game, names, last.seat)} ${CANCEL_NAME}. ${any} can cancel the cancel.`
  } else {
    stack = `${whose(game, names, last.seat, true)} ${CANCEL_NAME} cancelled the cancel, so ${card} stands again. ${any} can cancel it.`
  }
  return {
    played: `${nameOf(game, names, played.seat, true)} played ${card}${at}.${none}`,
    stack,
    stands,
    alibis: n,
    count: n === 0 ? '' : `${n} ${CANCEL_NAME}${n === 1 ? '' : 's'}`,
    aim: last
      ? `${whose(game, names, last.seat)} ${CANCEL_NAME}`
      : `${whose(game, names, played.seat)} ${card}`,
  }
}

export interface WindowClock {
  seconds: number
  // Share of the full window still to run, 0 to 1.
  left: number
}

export function windowClock(phase: PhaseView, now: number, windowMs: number): WindowClock | null {
  if (phase.kind !== 'window') return null
  const ms = Math.max(0, phase.deadline - now)
  return {
    seconds: Math.ceil(ms / 1000),
    left: windowMs > 0 ? Math.min(1, ms / windowMs) : 0,
  }
}

const ALIBI_ERRORS: Record<string, string> = {
  'wrong-phase': `Too late: the countdown ran out before your ${CANCEL_NAME} arrived.`,
  'card-not-in-hand': `That ${CANCEL_NAME} isn’t in your hand any more.`,
  'not-a-cancel-card': 'That card can’t cancel anything.',
  'seat-out': 'You’re out of this game.',
  'game-over': 'The game is over.',
}

export function alibiErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) {
      return ALIBI_ERRORS[error.code] ?? `Your ${CANCEL_NAME} isn’t allowed right now.`
    }
    if (error.status === 403) return 'You’re not playing in this game.'
    if (error.status === 401) return 'The table no longer knows this browser.'
    if (error.status === 503) return `The table is busy. Try your ${CANCEL_NAME} again.`
    return `Something went wrong at the table. Try your ${CANCEL_NAME} again.`
  }
  return `Couldn’t play your ${CANCEL_NAME}: the table can’t be reached. Check your connection and try again.`
}
