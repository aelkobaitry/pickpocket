import { RULES, advance, applyAction, isCurrentGame, newGame, viewFor } from '../src/game/index.js'
import type { GameState, Seat as GameSeat } from '../src/game/index.js'
import type { PersonView, RoomView, Status } from '../src/live/protocol.js'
import type { PlayerAction } from './action.js'
import { FILE_DECK, deckError, deckFrom } from './deck.js'
import type { DeckSource } from './deck.js'
import { ApiError } from './errors.js'
import { kittyHash, pickKittyName } from './kitty.js'

export const MAX_SEATS = 6
export const MIN_PLAYERS = 2
export const MAX_PEOPLE = 50

export const AWAY = '20 seconds'

// How long someone can be quiet before their place goes. A phone freezes the page while its owner sends
// the room's link, so a lobby waits longer; at a game the others would be waiting.
export const QUIET_PLAYING = '2 minutes'
export const QUIET_LOBBY = '10 minutes'

export type { PersonView, RoomView, Status }

export interface Person {
  id: string
  nickname: string
  status: Status
  seatOrder: number | null
  tokenHash: Uint8Array | null
  // last_seen more than 20 seconds ago, by the database clock; only shown, never speeds up play
  away: boolean
  // last_seen longer ago than QUIET_LOBBY, or QUIET_PLAYING from the start of a game to Back to lobby
  stale: boolean
  // The same, by QUIET_LOBBY alone.
  staleInLobby: boolean
  // A bot the host sat down: always seated, never away or stale.
  kitty: boolean
}

// What the host rule looks at.
export type Seat = Pick<Person, 'id' | 'status' | 'seatOrder' | 'away' | 'kitty'>

export interface Room {
  id: string
  code: string
  name: string
  isPublic: boolean
  // Hex token hashes of the people its host removed.
  removed: readonly string[]
  // Who made it, here or not.
  makerId: string | null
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
  // The caller's tab is in the background: it keeps their row fresh but doesn't mark their seat back.
  meHidden: boolean
  roomChanged: boolean
  deletes: string[]
  departures: string[]
  demotions: string[]
  promotions: string[]
  inserts: NewPerson[]
}

export function draftOf(
  room: Room,
  people: readonly Person[],
  meId: string | null,
  meHidden = false,
): Draft {
  return {
    room: { ...room },
    people: people.map((p) =>
      p.id === meId ? { ...p, away: false, stale: false, staleInLobby: false } : { ...p },
    ),
    meId,
    meHidden,
    roomChanged: false,
    deletes: [],
    departures: [],
    demotions: [],
    promotions: [],
    inserts: [],
  }
}

export function hasChanges(d: Draft): boolean {
  return (
    d.roomChanged ||
    d.deletes.length > 0 ||
    d.departures.length > 0 ||
    d.demotions.length > 0 ||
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

export function hostId(people: readonly Seat[]): string | null {
  const seated = bySeatOrder(people.filter((p) => p.status === 'seated' && !p.kitty))
  return (seated.find((p) => !p.away) ?? seated[0])?.id ?? null
}

export function promotionOrder(people: readonly Person[]): Person[] {
  return people.filter((p) => p.status === 'waiting' || p.status === 'watching')
}

export function applyPresence(d: Draft, now: number): void {
  if (d.room.game && !isCurrentGame(d.room.game)) clearGame(d)
  if (d.room.game) setGame(d, advance(d.room.game, now))
  const ids = d.room.game ? d.room.game.seats.map((s) => s.id) : []
  // The caller comes back first, so a choice can't finish on the others' marks with the caller's pick still open.
  const meAway = isRunning(d.room.game) && d.room.game.seats.find((s) => s.id === d.meId)?.away
  if (meAway && !d.meHidden) {
    setAway(d, d.meId!, false, now)
  }
  for (const id of ids) {
    const game = d.room.game
    if (!isRunning(game)) break
    if (id === d.meId) continue
    const seat = game.seats.find((s) => s.id === id)!
    const person = d.people.find((p) => p.id === id)
    // A stale heartbeat (often just an app switch) keeps the full turn; only someone who left gets the fast bot.
    if (!seat.away && (!person || person.status === 'left')) setAway(d, id, true, now)
  }
  dropQuietWatchers(d)
  settle(d)
}

// What a check-in reads of a game. deadline is missing once it is over, kittyAt with no kitty to move.
export interface Glance {
  rules: number
  phase: { kind: GameState['phase']['kind']; deadline: number | null; kittyAt: number | null }
  seats: Pick<GameSeat, 'id' | 'away'>[]
}

// Whether applyPresence would change anything, told from a glance. One case is left to the next view or deadline:
// a game of the current rules holding a card only newer code knows, which no glance shows.
export function isDue(
  game: Glance | null,
  people: readonly Person[],
  meId: string | null,
  meHidden: boolean,
  now: number,
): boolean {
  if (game && game.rules !== RULES) return true
  if (game && game.phase.kind !== 'over') {
    if ((game.phase.kittyAt ?? game.phase.deadline ?? 0) <= now) return true
    const gone = (id: string) => !people.some((p) => p.id === id && p.status !== 'left')
    if (game.seats.some((s) => (s.id === meId ? s.away && !meHidden : !s.away && gone(s.id)))) {
      return true
    }
  }
  // Settling looks at a game's phase kind and seat ids only.
  const room = { ...NO_ROOM, game: game as unknown as GameState | null }
  const d = draftOf(room, people, meId)
  dropQuietWatchers(d)
  settle(d)
  return hasChanges(d)
}

const NO_ROOM: Room = {
  id: '',
  code: '',
  name: '',
  isPublic: false,
  removed: [],
  makerId: null,
  version: 0,
  game: null,
  seatNames: null,
  gameNumber: 0,
}

function dropQuietWatchers(d: Draft): void {
  remove(d, (p) => (p.status === 'waiting' || p.status === 'watching') && p.stale)
}

export function settle(d: Draft): void {
  dropDesertedGame(d)
  if (isRunning(d.room.game)) return
  remove(d, (p) => p.status === 'left' || (p.status === 'seated' && p.stale))
  clearAbandonedGame(d)
  if (d.people.every((p) => p.kitty)) remove(d, () => true)
  const seated = bySeatOrder(d.people.filter((p) => p.status === 'seated'))
  // Seats from when the table took more players wait for a seat like anyone else.
  for (const person of seated.slice(MAX_SEATS)) {
    person.status = 'waiting'
    person.seatOrder = null
    d.demotions.push(person.id)
  }
  let count = Math.min(seated.length, MAX_SEATS)
  for (const person of promotionOrder(d.people)) {
    if (count >= MAX_SEATS) break
    person.status = 'seated'
    person.seatOrder = nextSeatOrder(d)
    d.promotions.push(person.id)
    count++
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
    staleInLobby: false,
    kitty: false,
  })
  d.inserts.push({ ...joiner, status })
  return status
}

export function addKitty(d: Draft, id: string, roll: number): void {
  requireHostBetweenGames(d)
  if (d.people.filter((p) => p.status === 'seated').length >= MAX_SEATS) {
    throw new ApiError(409, 'table-full')
  }
  if (d.people.length >= MAX_PEOPLE) throw new ApiError(409, 'room-full')
  const nickname = pickKittyName(
    d.people.map((p) => p.nickname),
    roll,
  )
  if (nickname === null) throw new ApiError(409, 'no-kitty-left')
  const kitty: NewPerson = { id, nickname, tokenHash: kittyHash(), status: 'seated' }
  d.people.push({
    ...kitty,
    seatOrder: nextSeatOrder(d),
    away: false,
    stale: false,
    staleInLobby: false,
    kitty: true,
  })
  d.inserts.push(kitty)
}

export function removeKitty(d: Draft, id: string): void {
  requireHostBetweenGames(d)
  if (!d.people.some((p) => p.id === id && p.kitty)) throw new ApiError(409, 'not-a-kitty')
  remove(d, (p) => p.id === id)
}

export function setPublic(d: Draft, isPublic: boolean): void {
  requireHostBetweenGames(d)
  if (d.room.isPublic === isPublic) return
  d.room.isPublic = isPublic
  d.roomChanged = true
}

// Someone in a seat, sent away for good. A person watching has no seat to free.
export function removeGuest(d: Draft, id: string): void {
  requireHostBetweenGames(d)
  const guest = d.people.find((p) => p.id === id && p.status === 'seated' && !p.kitty)
  if (!guest?.tokenHash || guest.id === d.meId) throw new ApiError(409, 'not-seated')
  // Whoever takes over as host while they are away can't put them out of their own room.
  if (guest.id === d.room.makerId) throw new ApiError(409, 'made-the-room')
  d.room.removed = [...d.room.removed, tokenHex(guest.tokenHash)]
  remove(d, (p) => p.id === id)
}

const tokenHex = (hash: Uint8Array) => Buffer.from(hash).toString('hex')

// What a removed person hears, here or on the way back in.
export function removedError(room: { code: string; name: string }): ApiError {
  return new ApiError(403, 'removed', undefined, { room: { code: room.code, name: room.name } })
}

export function refuseRemoved(d: Draft, hashes: readonly Uint8Array[]): void {
  if (hashes.some((hash) => d.room.removed.includes(tokenHex(hash)))) throw removedError(d.room)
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

export function startGame(
  d: Draft,
  now: number,
  seed: readonly number[],
  deckSource: DeckSource = FILE_DECK,
): void {
  requireHostBetweenGames(d)
  remove(d, (p) => p.status === 'left')
  const seated = bySeatOrder(d.people.filter((p) => p.status === 'seated'))
  if (seated.length < MIN_PLAYERS || seated.length > MAX_SEATS) {
    throw new ApiError(409, 'not-enough-players')
  }
  const deck = deckFrom(deckSource)
  let game: GameState
  try {
    game = newGame(
      seated.map((p) => p.id),
      seed,
      now,
      deck,
      {},
      seated.filter((p) => p.kitty).map((p) => p.id),
    )
  } catch (error) {
    throw deckError(error, deckSource)
  }
  setGame(d, game)
  d.room.seatNames = Object.fromEntries(seated.map((p) => [p.id, p.nickname]))
  d.room.gameNumber += 1
}

// Puts a finished game away, so every browser shows the lobby. A second press finds none and changes
// nothing.
export function backToLobby(d: Draft): void {
  requireHostBetweenGames(d)
  if (d.room.game) clearGame(d)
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

export function roomView(d: Draft, version: number, now: number): RoomView {
  const game = d.room.game
  const host = hostId(d.people)
  const seatIds = game ? game.seats.map((s) => s.id) : []
  const players = seatIds.flatMap((id) => d.people.filter((p) => p.id === id))
  // Whoever has a seat comes first, in the order they got it: the lobby seats people by it.
  const order = (p: Person) => p.seatOrder ?? Infinity
  const others = d.people
    .filter((p) => !seatIds.includes(p.id))
    .sort((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b)))
  const me = requireMe(d)
  return {
    version,
    serverNow: now,
    room: {
      id: d.room.id,
      code: d.room.code,
      name: d.room.name,
      isPublic: d.room.isPublic,
      people: [...players, ...others].map((p) => ({
        id: p.id,
        nickname: p.nickname,
        status: p.status,
        isHost: p.id === host,
        away: p.away || (isRunning(game) && !!game.seats.find((s) => s.id === p.id)?.away),
        ...(p.kitty ? { kitty: true as const } : {}),
        ...(p.id === d.room.makerId ? { madeRoom: true as const } : {}),
      })),
      hostId: host,
      gameNumber: d.room.gameNumber,
      seatNames: d.room.seatNames ? { ...d.room.seatNames } : null,
    },
    you: { id: me.id, nickname: me.nickname, status: me.status },
    game: game ? viewFor(game, seatOf(game, d.meId)) : null,
  }
}

function requireMe(d: Draft): Person {
  const me = d.people.find((p) => p.id === d.meId)
  if (!me) throw new ApiError(401, 'unknown-token')
  return me
}

function requireHostBetweenGames(d: Draft): void {
  if (hostId(d.people) !== requireMe(d).id) throw new ApiError(403, 'not-host')
  if (isRunning(d.room.game)) throw new ApiError(409, 'game-running')
}

function setGame(d: Draft, game: GameState): void {
  if (game === d.room.game) return
  d.room.game = game
  d.roomChanged = true
}

// Bots would play on alone for minutes, holding the table from the people watching.
function dropDesertedGame(d: Draft): void {
  const game = d.room.game
  if (!isRunning(game)) return
  const playing = (p: Person) => !p.kitty && p.status !== 'left' && !p.stale
  if (d.people.some((p) => playing(p) && seatOf(game, p.id))) return
  clearGame(d)
  // Someone who took over can start a game and leave it, which must not close the maker's lobby early.
  const maker = d.people.find((p) => p.id === d.room.makerId)
  if (maker) maker.stale = maker.staleInLobby
}

// Same rule as the client's results screen: people who weren't in the game see the lobby either way.
function clearAbandonedGame(d: Draft): void {
  const game = d.room.game
  if (!game) return
  const here = new Set(d.people.filter((p) => p.status !== 'left' && !p.kitty).map((p) => p.id))
  if (game.seats.some((s) => here.has(s.id))) return
  clearGame(d)
}

function clearGame(d: Draft): void {
  d.room.game = null
  d.room.seatNames = null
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

function bySeatOrder<P extends Seat>(people: P[]): P[] {
  return people.slice().sort((a, b) => (a.seatOrder ?? 0) - (b.seatOrder ?? 0))
}
