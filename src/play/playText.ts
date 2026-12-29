import {
  CARD_DEFS,
  canCounterAmong,
  canDouble,
  isCancelCard,
  legalTargetsAmong,
  needsSecondTarget,
  needsTarget,
  windowOutcome,
} from '../game/index.js'
import type { Card, LogEntry, PhaseView, PlayedView, PlayerView } from '../game/index.js'
import { ApiError } from '../live/index.js'
import type { ClientAction } from '../live/index.js'
import { cardLook, plural } from '../table/index.ts'

type Names = Readonly<Record<string, string>>

export const CANCEL_NAME = CARD_DEFS.find((def) => isCancelCard(def.kind))?.name ?? 'cancel card'
const nameFor = (effect: string, fallback: string) =>
  CARD_DEFS.find((def) => def.effect.type === effect)?.name ?? fallback
export const COUNTER_NAME = nameFor('reflect', 'counter card')
export const DOUBLE_NAME = nameFor('double', 'double card')

// `with` is the Dual Wield played alongside the card; `first` is the player already picked
// for a card that takes two.
export type PlayStart =
  | { kind: 'send'; action: ClientAction }
  | {
      kind: 'pick'
      cardId: string
      cardKind: string
      targets: string[]
      with?: string
      first?: string
    }
  | { kind: 'no-target'; cardId: string; cardKind: string; with?: string }
  | { kind: 'pair'; cardId: string; cardKind: string }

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

export function startPlay(
  game: PlayerView,
  cardId: string,
  withId?: string,
  first?: string,
): PlayStart | null {
  if (!canPlay(game)) return null
  const hand = game.hand ?? []
  const card = hand.find((c) => c.id === cardId)
  if (!card || card.id === withId) return null
  const wield = withId === undefined ? undefined : hand.find((c) => c.id === withId)
  if (withId !== undefined && (!wield || !canDouble(card.kind))) return null
  const partners = hand.filter((c) => c.id !== card.id && canDouble(c.kind))
  if (!wield && effectOf(card.kind) === 'double' && partners.length > 0) {
    return { kind: 'pair', cardId, cardKind: card.kind }
  }
  const paired = wield ? { with: wield.id } : {}
  if (!needsTarget(card.kind)) return { kind: 'send', action: { type: 'play', cardId, ...paired } }
  const targets = legalTargetsAmong(game.seats, game.you!)
  if (targets.length === 0) return { kind: 'no-target', cardId, cardKind: card.kind, ...paired }
  if (targets.length === 1) {
    const [target] = targets
    const second = needsSecondTarget(card.kind) ? { secondTarget: target } : {}
    return { kind: 'send', action: { type: 'play', cardId, target, ...second, ...paired } }
  }
  const picked = first !== undefined && targets.includes(first) ? { first } : {}
  return { kind: 'pick', cardId, cardKind: card.kind, targets, ...paired, ...picked }
}

export function aimText(cardKind: string, first?: string): string {
  if (!needsSecondTarget(cardKind)) return 'pick a player'
  const combo = effectOf(cardKind) === 'combo'
  if (first === undefined) return combo ? 'pick a player to take a card from' : 'pick a player'
  return combo
    ? 'pick a player to discard a card from, the same one or another'
    : 'pick a second player, the same one or another'
}

const ENGINE_ERRORS: Record<string, string> = {
  'wrong-phase': 'You can’t play a card right now.',
  'not-your-turn': 'It’s not your turn any more.',
  'card-not-in-hand': 'That card isn’t in your hand any more.',
  'illegal-target': 'That player can’t be targeted now. Pick someone else.',
  'target-required': 'That card needs a player. Pick one.',
  'no-target-allowed': 'That card doesn’t take a player.',
  'must-play': 'You still have to play a card this turn.',
  'not-a-double-card': `Only ${article(DOUBLE_NAME)} can be played with another card.`,
  'bad-partner': `${DOUBLE_NAME} can’t be played with that card.`,
  'duplicate-card': 'Pick a different card to play with it.',
  'game-over': 'The game is over.',
  'seat-out': 'You’re out of this game.',
}

export function partnerErrorText(kind: string): string {
  return `${DOUBLE_NAME} can’t be played with ${article(cardName(kind))}.`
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
  state: 'running' | 'none'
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
  return { state: 'none', seconds: 0, urgent: false }
}

export function clockText(clock: TurnClock): string {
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

export const listOf = (parts: readonly string[]) => textOf(listed(parts))

function listed(parts: readonly LogPart[]): LogPart[] {
  return parts.flatMap((part, i) =>
    i === 0 ? [part] : [i === parts.length - 1 ? ' and ' : ', ', part],
  )
}

export interface NamedSeat {
  id: string
  name: string
}

// You first, then the others as they come.
export function namedSeats(game: PlayerView, names: Names, ids: readonly string[]): NamedSeat[] {
  const ordered = [...ids].sort((a, b) => Number(b === game.you) - Number(a === game.you))
  return ordered.map((id, i) => ({ id, name: nameOf(game, names, id, i === 0) }))
}

export function seatList(game: PlayerView, names: Names, ids: readonly string[]): string {
  return listOf(namedSeats(game, names, ids).map((seat) => seat.name))
}

const cardName = (kind: string) => cardLook(kind).name

function article(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`
}

export function waitingText(game: PlayerView, names: Names): string {
  const phase = game.phase
  const who = (id: string) => nameOf(game, names, id)
  switch (phase.kind) {
    case 'play': {
      if (phase.optional) {
        if (game.turn.seat !== game.you) {
          return `Waiting for ${who(game.turn.seat)} to play another card or end their turn…`
        }
        return 'You may play another card, or end your turn.'
      }
      if (game.turn.seat !== game.you) return `Waiting for ${who(game.turn.seat)} to play a card…`
      const { bonusPlays } = game.turn
      return bonusPlays > 0
        ? `Your turn: play a card. You may play ${bonusPlays} more after it.`
        : 'Your turn: play a card.'
    }
    case 'choice':
      return choiceSummary(game, names)?.waiting ?? ''
    case 'window':
    case 'over':
      return ''
  }
}

// A line of the log in pieces, since names and card titles have colours of their own.
export type LogPart =
  string | { who: 'you' | 'other'; text: string } | { kind: string; text: string }

export interface LogLine {
  // The entry's place in the game's whole log.
  key: string
  parts: LogPart[]
}

export function textOf(parts: readonly LogPart[]): string {
  return parts.map((part) => (typeof part === 'string' ? part : part.text)).join('')
}

function line(words: TemplateStringsArray, ...parts: (number | LogPart | LogPart[])[]): LogPart[] {
  return words
    .flatMap((word, i) => {
      const part = parts[i] ?? []
      return [word, typeof part === 'number' ? `${part}` : part].flat()
    })
    .filter((part) => part !== '')
}

export function logParts(
  game: PlayerView,
  names: Names,
  entry: LogEntry,
  index = game.log.indexOf(entry),
): LogPart[] | null {
  const person = (id: string, text: string): LogPart => ({
    who: id === game.you ? 'you' : 'other',
    text,
  })
  const who = (id: string, start = false) => person(id, nameOf(game, names, id, start))
  const own = (id: string, start = false) => person(id, whose(game, names, id, start))
  const title = ({ kind }: Card): LogPart => ({ kind, text: cardName(kind) })
  const titles = (cards: readonly Card[]) => listed(cards.map(title))
  // Only the view of the seat that got the cards names them.
  const named = (cards: readonly Card[] | undefined) =>
    cards && cards.length > 0 ? line`: ${titles(cards)}` : []
  const seats = (ids: readonly string[]) =>
    listed(namedSeats(game, names, ids).map(({ id, name }) => person(id, name)))
  switch (entry.type) {
    case 'turn':
      return entry.extra
        ? line`${who(entry.seat, true)} ${takes(game, entry.seat)} an extra turn.`
        : null
    case 'play': {
      const card = title(entry.card)
      const at = aimedAt(entry.target, entry.secondTarget, who)
      const none = entry.target === undefined && needsTarget(entry.card.kind)
      const auto = entry.auto ? ' when time ran out' : ''
      const paired = entry.with ? line` with ${title(entry.with)}` : []
      const text = line`${who(entry.seat, true)} played ${card}${paired}${at}${auto}.`
      return none ? line`${text} Nobody could be targeted.` : text
    }
    case 'counter': {
      const text = line`${who(entry.seat, true)} played ${title(entry.card)}`
      const stack = windowBefore(game.log, index)
      if (!stack) return line`${text}.`
      const owner = windowOutcome(stack.played, stack.answers).player
      return line`${text} against ${own(owner)} ${title(stack.played.card)}.`
    }
    case 'turned': {
      const card = title(entry.card)
      if (entry.target === undefined) return line`${card} was turned back.`
      return line`${card} was turned back on ${who(entry.target)}, as if ${who(entry.seat)} played it.`
    }
    case 'marked': {
      if (entry.mark === 'skip') {
        return line`${own(entry.seat, true)} next turn will be skipped.`
      }
      if (entry.mark === 'extra-turn') {
        return line`${who(entry.seat, true)} will take an extra turn next time round.`
      }
      const plays = game.seats.find((s) => s.id === entry.seat)?.turnPlays ?? 2
      return line`${who(entry.seat, true)} can’t draw for the rest of the game, but may play ${plays} cards a turn.`
    }
    case 'skipped':
      return line`${own(entry.seat, true)} turn was skipped.`
    case 'alibi': {
      const text = line`${who(entry.seat, true)} played ${title(entry.card)}`
      const before = cancelledBy(game.log, index)
      if (!before) return line`${text}.`
      return line`${text} to cancel ${own(before.seat)} ${title(before.card)}.`
    }
    case 'pass':
      if (entry.auto) return line`${own(entry.seat, true)} turn ended when time ran out.`
      return line`${who(entry.seat, true)} ended ${entry.seat === game.you ? 'your' : 'their'} turn.`
    case 'cancelled':
      return line`${own(entry.seat, true)} ${title(entry.card)} was cancelled.`
    case 'took': {
      const n = entry.count === 1 ? 'a card' : plural(entry.count)
      if (gaveTo(game.log, index, entry.seat)) {
        return line`${who(entry.from, true)} gave ${who(entry.seat)} ${n}${named(entry.cards)}.`
      }
      return line`${who(entry.seat, true)} took ${n} from ${who(entry.from)}${named(entry.cards)}.`
    }
    case 'drew': {
      const n = entry.count === 1 ? 'a card' : plural(entry.count)
      return line`${who(entry.seat, true)} drew ${n} from the discard pile${named(entry.cards)}.`
    }
    case 'burned':
      return line`${who(entry.seat, true)} lost ${plural(entry.cards.length)} to the discard pile: ${titles(entry.cards)}.`
    case 'explosion': {
      const card = line`${own(entry.seat, true)} ${title(entry.card)}`
      return line`Explosion ${entry.round}: ${card} goes off${entry.round > 1 ? ' again' : ''}.`
    }
    case 'out': {
      const one = entry.seats.length === 1
      if (one && entry.seats[0] === game.you)
        return line`${person(game.you, 'You’re')} out of cards.`
      return line`${seats(entry.seats)} ${one ? 'is' : 'are'} out of cards.`
    }
    case 'over':
      if (entry.tie) return line`${seats(entry.winners)} tied.`
      return line`${seats(entry.winners)} won the game.`
  }
}

// Newest first.
export function logLines(game: PlayerView, names: Names, max = Infinity): LogLine[] {
  const lines: LogLine[] = []
  for (let i = game.log.length - 1; i >= 0 && lines.length < max; i--) {
    const parts = logParts(game, names, game.log[i], i)
    if (parts) lines.push({ key: String((game.logStart ?? 0) + i), parts })
  }
  return lines
}

// Cards a collect card brings in are logged right after its play, each giver as a 'took'.
function gaveTo(log: readonly LogEntry[], index: number, seat: string): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const entry = log[i]
    if (entry.type === 'took' || entry.type === 'alibi' || entry.type === 'counter') continue
    if (entry.type !== 'play' && entry.type !== 'turned') return false
    return entry.seat === seat && effectOf(entry.card.kind) === 'collect'
  }
  return false
}

// A turned card is the last Counterattacker's, so a Counterattack sent back names them as its owner.
function windowBefore(log: readonly LogEntry[], index: number) {
  const answers: { seat: string; card: Card }[] = []
  for (let i = index - 1; i >= 0; i--) {
    const entry = log[i]
    if (entry.type === 'play') return { played: entry, answers: answers.reverse() }
    if (entry.type !== 'alibi' && entry.type !== 'counter') return undefined
    answers.push({ seat: entry.seat, card: entry.card })
  }
  return undefined
}

function takes(game: PlayerView, id: string): string {
  return id === game.you ? 'take' : 'takes'
}

const effectOf = (kind: string) => cardLook(kind).effect

// A cancel card cancels the card or answer logged just before it in the same window.
function cancelledBy(log: readonly LogEntry[], index: number) {
  const entry = log[index - 1]
  return entry?.type === 'play' || entry?.type === 'alibi' || entry?.type === 'counter'
    ? entry
    : undefined
}

function whose(game: PlayerView, names: Names, id: string, start = false): string {
  if (id === game.you) return start ? 'Your' : 'your'
  return `${names[id] ?? 'Player'}’s`
}

export function cancelCards(game: PlayerView): Card[] {
  if (game.phase.kind !== 'window') return []
  const me = game.seats.find((seat) => seat.id === game.you)
  if (!me || me.out) return []
  // Not isCancelCard: it throws on a kind this bundle doesn't know, which a stale tab can meet.
  return (game.hand ?? []).filter((card) => cardLook(card.kind).effect === 'cancel')
}

// Counterattacks you could play now: only while the card, as the window stands, hits you.
export function counterCards(game: PlayerView): Card[] {
  const phase = game.phase
  if (phase.kind !== 'window' || game.you === null) return []
  if (!canCounterAmong(game.seats, phase.played, phase.alibis, game.you)) return []
  return (game.hand ?? []).filter((card) => cardLook(card.kind).effect === 'reflect')
}

// These rise and glow in your hand.
export function answerCardIds(game: PlayerView): string[] {
  const answers = new Set([...cancelCards(game), ...counterCards(game)].map((card) => card.id))
  return (game.hand ?? []).filter((card) => answers.has(card.id)).map((card) => card.id)
}

export interface WindowSummary {
  played: string
  stack: string
  // Who may answer, kept apart so a narrow screen can drop it.
  answer: string
  state: 'stands' | 'cancelled' | 'turned'
  stands: boolean
  alibis: number
  count: string
  // What one more cancel card would cancel, such as "Fox’s Burgle".
  aim: string
  // What a Counterattack from you would do, such as "turns Fox’s Burgle back on Fox".
  turn: string
}

export function windowSummary(game: PlayerView, names: Names): WindowSummary | null {
  const phase = game.phase
  if (phase.kind !== 'window') return null
  const { played, alibis } = phase
  const card = cardName(played.card.kind)
  const who = (id: string | undefined) => (id === undefined ? 'nobody' : nameOf(game, names, id))
  const any = `Anyone holding ${article(CANCEL_NAME)}`
  const outcome = windowOutcome(played, alibis)
  const isCounter = (entry: PlayedView | undefined) =>
    entry !== undefined && effectOf(entry.card.kind) === 'reflect'
  const last = alibis.at(-1)
  const below = alibis.at(-2)
  const now = outcome.turned ? `hits ${who(outcome.target)}` : 'stands again'
  let stack: string
  if (!last) stack = `No ${CANCEL_NAME} yet.`
  else if (isCounter(last)) {
    stack = `${whose(game, names, last.seat, true)} ${COUNTER_NAME} turned ${card} back on ${who(outcome.target)}.`
  } else if (!outcome.stands)
    stack = `Cancelled by ${whose(game, names, last.seat)} ${CANCEL_NAME}.`
  else if (isCounter(below)) {
    stack = `${whose(game, names, last.seat, true)} ${CANCEL_NAME} cancelled the ${COUNTER_NAME}, so ${card} ${now}.`
  } else {
    stack = `${whose(game, names, last.seat, true)} ${CANCEL_NAME} cancelled the cancel, so ${card} ${now}.`
  }
  const cancels =
    !last || (outcome.stands && !isCounter(last))
      ? 'it'
      : isCounter(last)
        ? `the ${COUNTER_NAME}`
        : 'the cancel'
  const counters = alibis.filter(isCounter).length
  const decoys = alibis.length - counters
  const counts = [
    decoys > 0 ? `${decoys} ${CANCEL_NAME}${decoys === 1 ? '' : 's'}` : '',
    counters > 0 ? `${counters} ${COUNTER_NAME}${counters === 1 ? '' : 's'}` : '',
  ].filter(Boolean)
  return {
    played: playedLine(game, names, played),
    stack,
    answer: `${any} can cancel ${cancels}.`,
    state: !outcome.stands ? 'cancelled' : outcome.turned ? 'turned' : 'stands',
    stands: outcome.stands,
    alibis: alibis.length,
    count: counts.join(' · '),
    aim: last
      ? `${whose(game, names, last.seat)} ${cardName(last.card.kind)}`
      : `${whose(game, names, played.seat)} ${card}`,
    turn: `turns ${whose(game, names, outcome.player)} ${card} back on ${outcome.player === game.you ? 'you' : 'them'}`,
  }
}

function aimedAt(
  target: string | undefined,
  second: string | undefined,
  who: (id: string) => LogPart,
): LogPart[] {
  if (target === undefined) return []
  if (second === undefined || second === target) return line` at ${who(target)}`
  return line` at ${who(target)} and ${who(second)}`
}

function playedLine(game: PlayerView, names: Names, played: PlayedView): string {
  const card = cardName(played.card.kind)
  const paired = played.with ? ` with ${cardName(played.with.kind)}` : ''
  const at = textOf(aimedAt(played.target, played.secondTarget, (id) => nameOf(game, names, id)))
  const none =
    played.target === undefined && needsTarget(played.card.kind) ? ' Nobody could be targeted.' : ''
  return `${nameOf(game, names, played.seat, true)} played ${card}${paired}${at}.${none}`
}

export interface CountdownClock {
  seconds: number
  // Share of the full countdown still to run, 0 to 1.
  left: number
  ms: number
}

export function countdown(deadline: number, now: number, fullMs: number): CountdownClock {
  const ms = Math.max(0, deadline - now)
  return {
    seconds: Math.ceil(ms / 1000),
    left: fullMs > 0 ? Math.min(1, ms / fullMs) : 0,
    ms,
  }
}

export function windowClock(phase: PhaseView, now: number, windowMs: number) {
  return phase.kind === 'window' ? countdown(phase.deadline, now, windowMs) : null
}

export function choiceClock(phase: PhaseView, now: number, choiceMs: number) {
  return phase.kind === 'choice' ? countdown(phase.deadline, now, choiceMs) : null
}

export function choiceLength(game: PlayerView): number {
  const { phase, config } = game
  if (phase.kind !== 'choice') return config.choiceMs
  const open = phase.choices.filter((c) => !c.answered)
  const away = (id: string) => game.seats.find((s) => s.id === id)?.away === true
  // The engine gives a choice left only to away seats the bot delay, not the full length.
  if (open.length > 0 && open.every((c) => away(c.seat))) return config.botDelayMs
  if (phase.choices.some((c) => c.own)) return config.ownChoiceMs
  if (phase.choices.some((c) => c.kind === 'cards')) return config.faceUpChoiceMs
  return config.choiceMs
}

export function secondsLeftText(seconds: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
  if (seconds < 60) return `${unit(seconds, 'second')} left`
  const rest = seconds % 60
  const minutes = unit(Math.floor(seconds / 60), 'minute')
  return `${rest === 0 ? minutes : `${minutes} ${unit(rest, 'second')}`} left`
}

export interface ChoiceSummary {
  played: string
  // What the view asks of you; null unless it gives you cards to pick from.
  ask: string | null
  waiting: string
  // Who has already picked, or ''.
  answered: string
}

export function choiceSummary(game: PlayerView, names: Names): ChoiceSummary | null {
  const phase = game.phase
  if (phase.kind !== 'choice') return null
  const { played, strike, choices, mine } = phase
  if (choices.some((c) => c.kind === 'blind')) return blindSummary(game, names, phase)
  const who = (id: string) => nameOf(game, names, id)
  const effect = effectOf(played.card.kind)
  const owner = strike.target ?? (mine?.kind === 'blind' ? undefined : mine?.from)
  let purpose = ''
  if (effect === 'take-chosen' && owner !== undefined) {
    purpose = ` to take from ${whose(game, names, owner)} hand`
  } else if (effect === 'collect') purpose = ` to give to ${who(strike.seat)}`
  else if (effect === 'all-discard') purpose = ' to discard'
  else if (effect === 'loot' && owner !== undefined) {
    purpose = ` to loot from ${whose(game, names, owner)} hand`
  }

  const again = phase.again ? ' again' : ''
  const open = choices.filter((c) => !c.answered)
  const done = choices.filter((c) => c.answered).map((c) => c.seat)
  let waiting = 'Waiting for the cards to move…'
  if (open.length === 1 && open[0].kind === 'rarity') {
    waiting = `Waiting for ${who(open[0].seat)} to pick a rarity${again}${purpose}…`
  } else if (open.length === 1) {
    waiting = `Waiting for ${who(open[0].seat)} to pick ${plural(open[0].count)}${purpose}…`
  } else if (open.length > 1) {
    const count = open[0].count
    const each = open.every((c) => c.count === count) ? `each pick ${plural(count)}` : 'pick cards'
    waiting = `Waiting for ${listOf(open.map((c) => who(c.seat)))} to ${each}${purpose}…`
  }
  const one = done.length === 1 && done[0] !== game.you
  return {
    played: playedLine(game, names, played),
    ask: !mine
      ? null
      : mine.kind === 'rarity'
        ? `${again ? 'It matched. ' : ''}Pick a rarity${again}${purpose}.`
        : mine.kind === 'cards'
          ? `Pick ${plural(mine.count)}${purpose}.`
          : null,
    waiting,
    answered:
      done.length === 0 ? '' : `${seatList(game, names, done)} ${one ? 'has' : 'have'} picked.`,
  }
}

// A face-down pick: one picker, from one hand or, in a Corpse Explosion round, several.
function blindSummary(
  game: PlayerView,
  names: Names,
  phase: Extract<PhaseView, { kind: 'choice' }>,
): ChoiceSummary {
  const open = phase.choices.filter((c) => c.kind === 'blind' && !c.answered)
  const picker = open[0]?.seat ?? phase.strike.seat
  const round = phase.round === undefined ? '' : `Explosion ${phase.round}: `
  const hands = (ids: string[]) => {
    const owners = ids.map((id) => whose(game, names, id))
    return ids.length === 1 ? `${owners[0]} hand` : `${listOf(owners)} hands`
  }
  const discard = open.some((c) => c.discard) ? ' to discard' : ''
  const from = open.flatMap((c) => (c.from === undefined ? [] : [c.from]))
  const picking = `${nameOf(game, names, picker, round === '')} ${picker === game.you ? 'are' : 'is'} picking`
  const waiting =
    from.length === 0
      ? 'Waiting for the cards to move…'
      : `${round}${picking} from ${hands(from)}${discard}…`
  let ask: string | null = null
  if (phase.mine?.kind === 'blind') {
    const picks = phase.mine.picks
    const count = picks[0]?.count ?? 1
    const same = picks.every((p) => p.count === count)
    const what =
      picks.length > 1 && same
        ? `${plural(count)} from each player`
        : picks.length > 1
          ? `cards from ${hands(picks.map((p) => p.from))}`
          : `${plural(count)} from ${hands(picks.map((p) => p.from))}`
    const verb = round === '' ? 'Pick' : 'pick'
    ask = `${round}${verb} ${what}${phase.mine.discard ? ' to discard' : ''}.`
  }
  return { played: playedLine(game, names, phase.played), ask, waiting, answered: '' }
}

const CHOICE_ERRORS: Record<string, string> = {
  'wrong-phase': 'Too late: time ran out, so a random pick was made for you.',
  'bad-spot': 'Those cards aren’t there any more.',
  'not-your-choice': 'There’s nothing for you to pick now.',
  'wrong-count': 'Pick exactly the number of cards asked for.',
  'bad-rarity': 'Pick one of the three rarities.',
  'duplicate-card': 'Pick each card only once.',
  'card-not-in-hand': 'Those cards aren’t there any more.',
  'seat-out': 'You’re out of this game.',
  'game-over': 'The game is over.',
}

export function choiceErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409)
      return CHOICE_ERRORS[error.code] ?? 'Your pick isn’t allowed right now.'
    if (error.status === 403) return 'You’re not playing in this game.'
    if (error.status === 401) return 'The table no longer knows this browser.'
    if (error.status === 503) return 'The table is busy. Confirm your pick again.'
    return 'Something went wrong at the table. Confirm your pick again.'
  }
  return 'Couldn’t send your pick: the table can’t be reached. Check your connection and try again.'
}

const ALIBI_ERRORS: Record<string, string> = {
  'wrong-phase': `Too late: the countdown ran out before your ${CANCEL_NAME} arrived.`,
  'card-not-in-hand': `That ${CANCEL_NAME} isn’t in your hand any more.`,
  'not-a-cancel-card': 'That card can’t cancel anything.',
  'seat-out': 'You’re out of this game.',
  'game-over': 'The game is over.',
}

const COUNTER_ERRORS: Record<string, string> = {
  'wrong-phase': `Too late: the countdown ran out before your ${COUNTER_NAME} arrived.`,
  'card-not-in-hand': `That ${COUNTER_NAME} isn’t in your hand any more.`,
  'not-targeted': `The card no longer hits you, so your ${COUNTER_NAME} can’t turn it.`,
  'not-a-counter-card': `That card isn’t ${article(COUNTER_NAME)}.`,
  'seat-out': 'You’re out of this game.',
  'game-over': 'The game is over.',
}

export function alibiErrorText(error: unknown): string {
  return answerErrorText(error, CANCEL_NAME, ALIBI_ERRORS)
}

export function counterErrorText(error: unknown): string {
  return answerErrorText(error, COUNTER_NAME, COUNTER_ERRORS)
}

function answerErrorText(error: unknown, name: string, engine: Record<string, string>): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return engine[error.code] ?? `Your ${name} isn’t allowed right now.`
    if (error.status === 403) return 'You’re not playing in this game.'
    if (error.status === 401) return 'The table no longer knows this browser.'
    if (error.status === 503) return `The table is busy. Try your ${name} again.`
    return `Something went wrong at the table. Try your ${name} again.`
  }
  return `Couldn’t play your ${name}: the table can’t be reached. Check your connection and try again.`
}
