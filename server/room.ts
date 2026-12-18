import { advance, applyAction, newGame, viewFor } from '../src/game/index.js'
import type { GameState, PlayerView } from '../src/game/index.js'
import type { PlayerAction } from './action.js'
import { ApiError } from './errors.js'

export const MAX_SEATS = 8
export const MIN_PLAYERS = 3
export const MAX_PEOPLE = 50

export type Status = 'seated' | 'waiting' | 'watching' | 'left'

export interface Person {
  id: string
  nickname: string
  status: Status
  seatOrder: number | null
  tokenHash: Uint8Array | null
  // last_seen more than 20 seconds ago, by the database clock
  away: boolean
  // last_seen more than 2 minutes ago
  stale: boolean
}

export interface Room {
  version: number
  game: GameState | null
  seatNames: Record<string, string> | null
  gameNumber: number
}

export interface NewPerson {
  id: string
  nickname: string
  tokenHash: Uint8Array
  status: Status
}

export interface Draft {
  room: Room
  // In join order; rows planned for deletion are already gone.
  people: Person[]
  meId: string | null
  roomChanged: boolean
  deletes: string[]
  departures: string[]
  promotions: string[]
  inserts: NewPerson[]
}

export function draftOf(room: Room, people: readonly Person[], meId: string | null): Draft {
  return {
    room: { ...room },
    people: people.map((p) => (p.id === meId ? { ...p, away: false, stale: false } : { ...p })),
    meId,
    roomChanged: false,
    deletes: [],
    departures: [],
    promotions: [],
    inserts: [],
  }
}

export function hasChanges(d: Draft): boolean {
  return (
    d.roomChanged ||
    d.deletes.length > 0 ||
    d.departures.length > 0 ||
    d.promotions.length > 0 ||
    d.inserts.length > 0
  )
}

export function isRunning(game: GameState | null): game is GameState {
  return game !== null && game.phase.kind !== 'over'
}

export function seatOf(game: GameState | null, id: string | null): string | null {
  return game && id !== null && game.seats.some((s) => s.id === id) ? id : null
}

export function hostId(people: readonly Person[]): string | null {
  const seated = bySeatOrder(people.filter((p) => p.status === 'seated'))
  return (seated.find((p) => !p.away) ?? seated[0])?.id ?? null
}

export function promotionOrder(people: readonly Person[]): Person[] {
  return people.filter((p) => p.status === 'waiting' || p.status === 'watching')
}

export function applyPresence(d: Draft, now: number): void {
  if (d.room.game) setGame(d, advance(d.room.game, now))
  const ids = d.room.game ? d.room.game.seats.map((s) => s.id) : []
  // The caller comes back first, so a choice can't finish on the others' marks with the caller's pick still open.
  if (isRunning(d.room.game) && d.room.game.seats.find((s) => s.id === d.meId)?.away) {
    setAway(d, d.meId!, false, now)
  }
  for (const id of ids) {
    const game = d.room.game
    if (!isRunning(game)) break
    if (id === d.meId) continue
    const seat = game.seats.find((s) => s.id === id)!
    const person = d.people.find((p) => p.id === id)
    if (!seat.away && (!person || person.away)) setAway(d, id, true, now)
  }
  remove(d, (p) => (p.status === 'waiting' || p.status === 'watching') && p.stale)
  settle(d)
}

export function settle(d: Draft): void {
  if (isRunning(d.room.game)) return
  remove(d, (p) => p.status === 'left' || (p.status === 'seated' && p.stale))
  let seated = d.people.filter((p) => p.status === 'seated').length
  for (const person of promotionOrder(d.people)) {
    if (seated >= MAX_SEATS) break
    person.status = 'seated'
    person.seatOrder = nextSeatOrder(d)
    d.promotions.push(person.id)
    seated++
  }
}

export function addPerson(
  d: Draft,
  joiner: { id: string; nickname: string; tokenHash: Uint8Array },
): Status {
  if (d.people.length >= MAX_PEOPLE) throw new ApiError(409, 'room-full')
  const count = (...statuses: Status[]) =>
    d.people.filter((p) => statuses.includes(p.status)).length
  const status: Status = isRunning(d.room.game)
    ? count('seated', 'waiting') < MAX_SEATS
      ? 'waiting'
      : 'watching'
    : count('seated') < MAX_SEATS
      ? 'seated'
      : 'watching'
  d.people.push({
    ...joiner,
    status,
    seatOrder: status === 'seated' ? nextSeatOrder(d) : null,
    away: false,
    stale: false,
  })
  d.inserts.push({ ...joiner, status })
  return status
}

export function removePerson(d: Draft, now: number): void {
  const me = requireMe(d)
  if (isRunning(d.room.game) && seatOf(d.room.game, me.id)) {
    me.status = 'left'
    me.tokenHash = null
    me.seatOrder = null
    d.departures.push(me.id)
    if (!d.room.game.seats.find((s) => s.id === me.id)!.away) setAway(d, me.id, true, now)
  } else {
    remove(d, (p) => p.id === me.id)
  }
}

export function startGame(d: Draft, now: number, seed: readonly number[]): void {
  const me = requireMe(d)
  if (hostId(d.people) !== me.id) throw new ApiError(403, 'not-host')
  if (isRunning(d.room.game)) throw new ApiError(409, 'game-running')
  remove(d, (p) => p.status === 'left')
  const seated = bySeatOrder(d.people.filter((p) => p.status === 'seated'))
  if (seated.length < MIN_PLAYERS || seated.length > MAX_SEATS) {
    throw new ApiError(409, 'not-enough-players')
  }
  setGame(
    d,
    newGame(
      seated.map((p) => p.id),
      seed,
      now,
    ),
  )
  d.room.seatNames = Object.fromEntries(seated.map((p) => [p.id, p.nickname]))
  d.room.gameNumber += 1
}

// Not thrown, so the cycle still commits what advance and presence changed.
export function takeAction(d: Draft, action: PlayerAction, now: number): ApiError | null {
  const game = d.room.game
  const seat = seatOf(game, d.meId)
  if (!game || seat === null) return new ApiError(403, 'not-playing')
  const result = applyAction(game, { ...action, seat }, now)
  if (!result.ok) return new ApiError(409, result.error)
  setGame(d, result.state)
  return null
}

export interface PersonView {
  id: string
  nickname: string
  status: Status
  isHost: boolean
  away: boolean
}

export interface RoomView {
  version: number
  serverNow: number
  room: {
    people: PersonView[]
    hostId: string | null
    gameNumber: number
    seatNames: Record<string, string> | null
  }
  you: { id: string; nickname: string; status: Status } | null
  game: PlayerView | null
}

export function roomView(d: Draft, version: number, now: number): RoomView {
  const game = d.room.game
  const host = hostId(d.people)
  const seatIds = game ? game.seats.map((s) => s.id) : []
  const players = seatIds.flatMap((id) => d.people.filter((p) => p.id === id))
  const others = d.people.filter((p) => !seatIds.includes(p.id))
  const me = d.people.find((p) => p.id === d.meId)
  return {
    version,
    serverNow: now,
    room: {
      people: [...players, ...others].map((p) => ({
        id: p.id,
        nickname: p.nickname,
        status: p.status,
        isHost: p.id === host,
        away: isRunning(game) ? (game.seats.find((s) => s.id === p.id)?.away ?? p.away) : p.away,
      })),
      hostId: host,
      gameNumber: d.room.gameNumber,
      seatNames: d.room.seatNames ? { ...d.room.seatNames } : null,
    },
    you: me ? { id: me.id, nickname: me.nickname, status: me.status } : null,
    game: game ? viewFor(game, seatOf(game, d.meId)) : null,
  }
}

function requireMe(d: Draft): Person {
  const me = d.people.find((p) => p.id === d.meId)
  if (!me) throw new ApiError(401, 'unknown-token')
  return me
}

function setGame(d: Draft, game: GameState): void {
  if (game === d.room.game) return
  d.room.game = game
  d.roomChanged = true
}

function setAway(d: Draft, seat: string, away: boolean, now: number): void {
  const result = applyAction(d.room.game!, { type: 'setAway', seat, away }, now)
  if (!result.ok) throw new ApiError(409, result.error)
  setGame(d, result.state)
}

function remove(d: Draft, doomed: (p: Person) => boolean): void {
  for (const p of d.people) if (doomed(p)) d.deletes.push(p.id)
  d.people = d.people.filter((p) => !doomed(p))
}

// Placeholders that keep the sequence's order; the real values come from nextval at save time.
function nextSeatOrder(d: Draft): number {
  return Math.max(0, ...d.people.map((p) => p.seatOrder ?? 0)) + 1
}

function bySeatOrder(people: Person[]): Person[] {
  return people.slice().sort((a, b) => (a.seatOrder ?? 0) - (b.seatOrder ?? 0))
}
