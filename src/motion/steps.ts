import { logEnd } from '../game/index.js'
import type { Card, LogEntry, PlayerView } from '../game/index.js'

// Where a card is on the table. A seat that is you means your hand.
export type Spot =
  { at: 'deck' } | { at: 'discard' } | { at: 'seat'; seat: string } | { at: 'front'; seat: string }

export interface Flight {
  from: Spot
  to: Spot
  // The face this viewer may see; null flies a back the whole way.
  card: Card | null
  // Starts as a back and turns face up on the way.
  turn?: true
  // One of your own cards leaving your hand, so it lifts from its place there.
  fromCard?: string
  // One arriving in your hand, so it lands on its place there.
  toCard?: string
  // Taken from you: it stops where you can read it, and turns face down as it goes to its new player.
  lost?: true
  // One of the game's first hands: the deck counts it until it lands.
  dealt?: true
}

export type MotionStep =
  | { kind: 'move'; flights: Flight[]; bursts?: string[] }
  // The game's first hands, dealt from the deck one card each at a time.
  | { kind: 'deal'; flights: Flight[] }
  // A card played: it lifts from the player, shows large in the middle, then lands.
  | { kind: 'play'; flight: Flight; with?: Flight }
  | { kind: 'banner'; text: string }
  // A Giant Shield has just gone up over each of these players.
  | { kind: 'field'; seats: string[] }

const DECK: Spot = { at: 'deck' }
const DISCARD: Spot = { at: 'discard' }
const seatSpot = (seat: string): Spot => ({ at: 'seat', seat })

// The steps that show how the table got from one view to the next, from the log entries added in
// between. Only what the newer view lets this viewer see is used.
export function motionSteps(prev: PlayerView, next: PlayerView): MotionStep[] {
  return cardSteps(prev, next).flatMap((step) => {
    const seats = flightsOf(step).flatMap(({ to }) =>
      to.at === 'front' && next.seats.some((s) => s.id === to.seat && s.shielded) ? [to.seat] : [],
    )
    return seats.length > 0 ? [step, { kind: 'field', seats: [...new Set(seats)] }] : [step]
  })
}

// A game that has just started and nobody has played in yet: everyone's first cards go round from the
// deck, whoever starts first, and then the starter's own draw. Nothing once the game has moved on.
export function dealSteps(game: PlayerView): MotionStep[] {
  const [first] = game.log
  if (logEnd(game) !== 1 || first.type !== 'turn') return []
  const { you } = game
  const starts = game.seats.findIndex((s) => s.id === first.seat)
  const order = [...game.seats.slice(starts), ...game.seats.slice(0, starts)]
  const dealt = order.map((s) => s.cardCount - (first.drew && s.id === first.seat ? 1 : 0))
  const hand = [...(game.hand ?? [])]
  const drawn = first.drew && first.seat === you ? hand.splice(-1) : []
  const flights: Flight[] = []
  for (let round = 0; round < Math.max(...dealt); round++) {
    order.forEach((seat, i) => {
      if (round < dealt[i]) flights.push({ ...draw(seat.id, you, hand), dealt: true })
    })
  }
  const steps: MotionStep[] = [{ kind: 'deal', flights }]
  if (first.drew) steps.push({ kind: 'move', flights: [draw(first.seat, you, drawn)] })
  return steps
}

function cardSteps(prev: PlayerView, next: PlayerView): MotionStep[] {
  if (prev.you !== next.you || !continues(prev, next)) return []
  const start = logEnd(prev) - (next.logStart ?? 0)
  const added = next.log.slice(start)
  const raised = raisedShields(prev, next)
  const steps: MotionStep[] = raised.length > 0 ? [{ kind: 'move', flights: raised }] : []
  if (added.length === 0) return steps
  const you = next.you
  const known = new Set((prev.hand ?? []).map((c) => c.id))
  const held = new Set((next.hand ?? []).map((c) => c.id))
  const named = new Set<string>()
  for (const entry of added) {
    if (entry.type === 'took' || entry.type === 'drew') entry.cards?.forEach((c) => named.add(c.id))
    if (entry.type === 'play' || entry.type === 'alibi' || entry.type === 'counter') {
      named.add(entry.card.id)
      if (entry.type === 'play' && entry.with) named.add(entry.with.id)
    }
    if (entry.type === 'burned') entry.cards.forEach((c) => named.add(c.id))
  }
  // Your draws from the deck are the new cards in your hand that no entry names.
  const drawn = (next.hand ?? []).filter((c) => !known.has(c.id) && !named.has(c.id))
  // Cards that left your hand to another player, whose entries don't name them for you: all but those
  // you played or discarded. A taker may have played one on already.
  const spent = new Set(added.flatMap((entry) => spentBy(entry, you)).map((c) => c.id))
  const given = (prev.hand ?? []).filter((c) => !held.has(c.id) && !spent.has(c.id))

  const shieldsDropped = droppedShields(prev, next)
  let dropsPlaced = shieldsDropped.length === 0
  const placeDrops = () => {
    if (dropsPlaced) return
    dropsPlaced = true
    steps.push({ kind: 'move', flights: shieldsDropped })
  }

  for (let i = 0; i < added.length; i++) {
    const entry = added[i]
    switch (entry.type) {
      case 'turn':
        placeDrops()
        if (entry.drew) steps.push({ kind: 'move', flights: [draw(entry.seat, you, drawn)] })
        break
      case 'skipped':
        placeDrops()
        break
      case 'play':
      case 'alibi':
      case 'counter': {
        const shielded = next.seats.some(
          (s) => s.id === entry.seat && s.inFront.some((c) => c.id === entry.card.id),
        )
        const to: Spot = shielded ? { at: 'front', seat: entry.seat } : DISCARD
        const flight = leave(entry.seat, you, entry.card, to)
        const step: MotionStep = { kind: 'play', flight }
        if (entry.type === 'play' && entry.with) {
          step.with = leave(entry.seat, you, entry.with, DISCARD)
        }
        steps.push(step)
        break
      }
      case 'explosion':
        steps.push({ kind: 'banner', text: `Explosion ${entry.round}` })
        break
      case 'took':
      case 'drew':
      case 'burned': {
        // Entries of one kind in a row happened at once, so they move together.
        const run: LogEntry[] = [entry]
        while (i + 1 < added.length && added[i + 1].type === entry.type) run.push(added[++i])
        const flights = run.flatMap((e) => moves(e, you, given))
        const step: MotionStep = { kind: 'move', flights }
        if (entry.type === 'burned' && next.log[start + i - run.length]?.type === 'explosion') {
          step.bursts = [...new Set(run.map((e) => ('seat' in e ? e.seat : '')))]
        }
        if (flights.length > 0) steps.push(step)
        break
      }
    }
  }
  placeDrops()
  return steps
}

function spentBy(entry: LogEntry, seat: string | null): Card[] {
  if (!('seat' in entry) || entry.seat !== seat) return []
  if (entry.type === 'burned') return entry.cards
  if (entry.type === 'play') return entry.with ? [entry.card, entry.with] : [entry.card]
  return entry.type === 'alibi' || entry.type === 'counter' ? [entry.card] : []
}

// A play this browser shows before the server has answered: only the server knows when it happened.
export const UNCONFIRMED_AT = -1

type Logged = Pick<PlayerView, 'log' | 'logStart'>

// The newer log carries on from the older one, so its new entries are what happened in between.
// Not when the newer one has dropped entries this browser never saw.
export function continues(prev: Logged, next: Logged): boolean {
  const seen = logEnd(prev) - (next.logStart ?? 0)
  if (seen < 0 || next.log.length < seen) return false
  if (prev.log.length === 0) return seen === 0
  const a = prev.log[prev.log.length - 1]
  const b = next.log[seen - 1]
  if (a.type === 'play' && a.at === UNCONFIRMED_AT) {
    return b?.type === 'play' && b.seat === a.seat && b.card.id === a.card.id
  }
  return b !== undefined && a.at === b.at && a.type === b.type
}

function draw(seat: string, you: string | null, drawn: Card[]): Flight {
  if (seat !== you) return { from: DECK, to: seatSpot(seat), card: null }
  const card = drawn.shift()
  if (!card) return { from: DECK, to: seatSpot(seat), card: null }
  return { from: DECK, to: seatSpot(seat), card, turn: true, toCard: card.id }
}

// A card everyone sees, leaving a player's hand: a back from another player's fan turns face up.
function leave(seat: string, you: string | null, card: Card, to: Spot): Flight {
  if (seat === you) return { from: seatSpot(seat), to, card, fromCard: card.id }
  return { from: seatSpot(seat), to, card, turn: true }
}

function moves(entry: LogEntry, you: string | null, given: Card[]): Flight[] {
  switch (entry.type) {
    case 'took':
      return Array.from({ length: entry.count }, (_, k): Flight => {
        const flight: Flight = { from: seatSpot(entry.from), to: seatSpot(entry.seat), card: null }
        const mine = entry.seat === you ? entry.cards?.[k] : undefined
        if (mine) Object.assign(flight, { card: mine, turn: true, toCard: mine.id })
        // You knew your own cards, so only you see which ones go. When one view brings two takers, who
        // got which isn't known, and the cards arrive face down.
        const gone = entry.from === you ? given.shift() : undefined
        if (gone) Object.assign(flight, { card: gone, fromCard: gone.id, lost: true })
        return flight
      })
    case 'drew':
      return Array.from({ length: entry.count }, (_, k): Flight => {
        const mine = entry.seat === you ? entry.cards?.[k] : undefined
        return mine
          ? { from: DISCARD, to: seatSpot(entry.seat), card: mine, toCard: mine.id }
          : { from: DISCARD, to: seatSpot(entry.seat), card: null }
      })
    case 'burned':
      return entry.cards.map((card) => leave(entry.seat, you, card, DISCARD))
    default:
      return []
  }
}

// A Giant Shield goes from in front of its seat to the discard pile when that seat's turn comes.
function droppedShields(prev: PlayerView, next: PlayerView): Flight[] {
  const onPile = new Set(next.discard.map((c) => c.id))
  return prev.seats.flatMap((before) => {
    const after = next.seats.find((s) => s.id === before.id)
    const still = new Set(after?.inFront.map((c) => c.id) ?? [])
    return before.inFront
      .filter((c) => !still.has(c.id) && onPile.has(c.id))
      .map((card): Flight => ({ from: { at: 'front', seat: before.id }, to: DISCARD, card }))
  })
}

// A Giant Shield shows on the discard pile while its window is open, and goes in front of its
// player once it closes, with no log entry of its own.
function raisedShields(prev: PlayerView, next: PlayerView): Flight[] {
  const onPile = new Set(prev.discard.map((c) => c.id))
  return next.seats.flatMap((after) => {
    const before = prev.seats.find((s) => s.id === after.id)
    const was = new Set(before?.inFront.map((c) => c.id) ?? [])
    return after.inFront
      .filter((c) => !was.has(c.id) && onPile.has(c.id))
      .map((card): Flight => ({ from: DISCARD, to: { at: 'front', seat: after.id }, card }))
  })
}

export function flightsOf(step: MotionStep): Flight[] {
  if (step.kind === 'banner' || step.kind === 'field') return []
  if (step.kind === 'move' || step.kind === 'deal') return step.flights
  return step.with ? [step.flight, step.with] : [step.flight]
}

// What the table holds back until the steps land: cards on their way to a seat's fan, your hand,
// the discard pile or in front of a seat. Cards are named by id wherever the viewer sees them.
export interface Held {
  seats: Record<string, number>
  hand: string[]
  discard: string[]
  front: string[]
  // Cards of the first hands not dealt yet.
  deck: number
}

export const NOTHING_HELD: Held = { seats: {}, hand: [], discard: [], front: [], deck: 0 }

export function heldBy(steps: readonly MotionStep[], you: string | null): Held {
  const held: Held = { ...NOTHING_HELD, seats: {} }
  for (const flight of steps.flatMap(flightsOf)) addHeld(held, flight, you, 1)
  return held
}

export function addHeld(held: Held, flight: Flight, you: string | null, sign: 1 | -1): Held {
  const { to } = flight
  const change = (ids: string[], id: string | undefined) => {
    if (!id) return ids
    if (sign > 0) return [...ids, id]
    const at = ids.indexOf(id)
    return at < 0 ? ids : [...ids.slice(0, at), ...ids.slice(at + 1)]
  }
  if (flight.dealt) held.deck = Math.max(0, held.deck + sign)
  if (to.at === 'discard') held.discard = change(held.discard, flight.card?.id)
  else if (to.at === 'front') held.front = change(held.front, flight.card?.id)
  else if (to.at === 'seat' && to.seat === you) held.hand = change(held.hand, flight.toCard)
  else if (to.at === 'seat') {
    const n = Math.max(0, (held.seats[to.seat] ?? 0) + sign)
    held.seats = { ...held.seats, [to.seat]: n }
  }
  return held
}

export function sameHeld(a: Held, b: Held): boolean {
  const same = (x: readonly string[], y: readonly string[]) =>
    x.length === y.length && x.every((id, i) => id === y[i])
  const seats = new Set([...Object.keys(a.seats), ...Object.keys(b.seats)])
  return (
    same(a.hand, b.hand) &&
    same(a.discard, b.discard) &&
    same(a.front, b.front) &&
    a.deck === b.deck &&
    [...seats].every((seat) => (a.seats[seat] ?? 0) === (b.seats[seat] ?? 0))
  )
}
