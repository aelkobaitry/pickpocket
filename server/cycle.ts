import type postgres from 'postgres'
import type { Sql, TransactionSql } from 'postgres'
import { trimLog } from '../src/game/index.js'
import type { GameState } from '../src/game/index.js'
import { broadcastVersion } from './broadcast.js'
import { ApiError } from './errors.js'
import { isKittyHash } from './kitty.js'
import { applyPresence, draftOf, hasChanges, settle } from './room.js'
import type { Draft, Person, Room, Status } from './room.js'
import { hashToken } from './token.js'

export const MAX_RETRIES = 3

// The room for everyone who doesn't name one: the only one until people can create their own.
export const MAIN_ROOM = 'main'

// Integration tests replace now to move game time without sleeping.
export const clock = { now: (): number => Date.now() }

export type Auth =
  | { kind: 'none'; room: string }
  | { kind: 'required'; token: string | null; hidden?: boolean }
  | { kind: 'optional'; token: string | null; hidden?: boolean }

export interface CycleResult<T> {
  version: number
  draft: Draft
  now: number
  value: T
  saved: boolean
}

export class StaleVersion extends Error {}

type Change<T> = (d: Draft, now: number) => T
type Db = Sql | TransactionSql

export async function runLocked<T>(
  sql: Sql,
  auth: Auth,
  change: Change<T>,
): Promise<CycleResult<T>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await sql.begin((tx) => lockedAttempt(tx, auth, change))
      if (result.saved) await announce(result.draft.room.id, result.version)
      return result
    } catch (error) {
      if (!isRetryable(error)) throw error
      if (attempt >= MAX_RETRIES) throw new ApiError(503, 'busy')
    }
  }
}

export async function readOrLock(sql: Sql, auth: Auth): Promise<CycleResult<undefined>> {
  const loaded = await sql.begin('isolation level repeatable read read only', async (tx) => {
    const room = await selectRoom(tx, auth, false)
    return { room, people: await selectPeople(tx, room.id) }
  })
  const now = clock.now()
  const me = authenticate(loaded.people, auth)
  const draft = draftOf(loaded.room, loaded.people, me?.id ?? null, hiddenOf(auth))
  applyPresence(draft, now)
  if (hasChanges(draft)) return runLocked(sql, auth, () => undefined)
  if (me) {
    await sql`
      update people set last_seen = statement_timestamp()
      where id = ${me.id} and last_seen < statement_timestamp() - interval '5 seconds'`
  }
  return { version: loaded.room.version, draft, now, value: undefined, saved: false }
}

async function lockedAttempt<T>(
  tx: TransactionSql,
  auth: Auth,
  change: Change<T>,
): Promise<CycleResult<T>> {
  const room = await selectRoom(tx, auth, true)
  const now = clock.now()
  const people = await selectPeople(tx, room.id)
  const me = authenticate(people, auth)
  if (me) await tx`update people set last_seen = statement_timestamp() where id = ${me.id}`

  const draft = draftOf(room, people, me?.id ?? null, hiddenOf(auth))
  applyPresence(draft, now)
  const value = change(draft, now)
  settle(draft)
  if (!hasChanges(draft)) return { version: room.version, draft, now, value, saved: false }
  if (draft.room.game) draft.room.game = trimLog(draft.room.game)

  const saved = await tx`
    update rooms set
      game = ${json(tx, draft.room.game)},
      seat_names = ${json(tx, draft.room.seatNames)},
      game_number = ${draft.room.gameNumber},
      version = version + 1,
      updated_at = now()
    where id = ${room.id} and version = ${room.version}
    returning version`
  if (saved.length === 0) throw new StaleVersion()
  await writePeople(tx, draft)
  return { version: Number(saved[0].version), draft, now, value, saved: true }
}

async function writePeople(tx: TransactionSql, d: Draft): Promise<void> {
  if (d.deletes.length > 0) await tx`delete from people where id in ${tx(d.deletes)}`
  for (const id of d.departures) {
    await tx`
      update people set status = 'left', token_hash = null, seat_order = null
      where id = ${id}`
  }
  for (const id of d.demotions) {
    await tx`update people set status = 'waiting', seat_order = null where id = ${id}`
  }
  // One row at a time, so seat_order follows join order.
  for (const id of d.promotions) {
    await tx`
      update people set status = 'seated', seat_order = nextval('people_seat_order_seq')
      where id = ${id}`
  }
  for (const p of d.inserts) {
    const seatOrder = p.status === 'seated' ? tx`nextval('people_seat_order_seq')` : tx`null`
    await tx`
      insert into people (id, room_id, nickname, token_hash, status, seat_order)
      values (${p.id}, ${d.room.id}, ${p.nickname}, ${Buffer.from(p.tokenHash)}, ${p.status}, ${seatOrder})`
  }
}

// Null when only the token can say which room it is.
function roomAsked(auth: Auth): string | null {
  if (auth.kind === 'none') return auth.room
  return auth.kind === 'optional' && auth.token === null ? MAIN_ROOM : null
}

// A token is in one room at most. Looking it up locks no people row, and the person may be gone once
// the room lock is held: authenticate checks again.
async function selectRoom(db: Db, auth: Auth, lock: boolean): Promise<Room> {
  const asked = roomAsked(auth)
  const id =
    asked === null
      ? db`(select room_id from people where token_hash = ${tokenHash(auth)})`
      : db`${asked}`
  const [row] = await db`
    select id, version, game, seat_names, game_number from rooms
    where id = ${id} ${lock ? db`for update of rooms` : db``}`
  if (!row) {
    if (asked === null) throw new ApiError(401, 'unknown-token')
    throw new Error('The room row is missing')
  }
  return {
    id: row.id as string,
    version: Number(row.version),
    game: (row.game as GameState | null) ?? null,
    seatNames: (row.seat_names as Record<string, string> | null) ?? null,
    gameNumber: Number(row.game_number),
  }
}

async function selectPeople(db: Db, roomId: string): Promise<Person[]> {
  const rows = await db`
    select id, nickname, token_hash, status, seat_order,
      last_seen < statement_timestamp() - interval '20 seconds' as away,
      last_seen < statement_timestamp() - interval '2 minutes' as stale
    from people
    where room_id = ${roomId}
    order by joined_at, id`
  return rows.map((r) => {
    const tokenHash = (r.token_hash as Buffer | null) ?? null
    const kitty = isKittyHash(tokenHash)
    return {
      id: r.id as string,
      nickname: r.nickname as string,
      status: r.status as Status,
      seatOrder: r.seat_order === null ? null : Number(r.seat_order),
      tokenHash,
      away: !kitty && (r.away as boolean),
      stale: !kitty && (r.stale as boolean),
      kitty,
    }
  })
}

function tokenHash(auth: Auth): Buffer | null {
  return auth.kind !== 'none' && auth.token ? hashToken(auth.token) : null
}

function authenticate(people: readonly Person[], auth: Auth): Person | null {
  if (roomAsked(auth) !== null) return null
  const hash = tokenHash(auth)
  const me = hash && people.find((p) => p.tokenHash !== null && hash.equals(p.tokenHash))
  if (me) return me
  throw new ApiError(401, 'unknown-token')
}

function hiddenOf(auth: Auth): boolean {
  return auth.kind !== 'none' && auth.hidden === true
}

function json(tx: TransactionSql, value: object | null) {
  return value === null ? null : tx.json(value as postgres.JSONValue)
}

function isRetryable(error: unknown): boolean {
  if (error instanceof StaleVersion) return true
  const code = (error as { code?: unknown } | null)?.code
  return code === '40P01' || code === '40001'
}

async function announce(roomId: string, version: number): Promise<void> {
  try {
    await broadcastVersion(roomId, version)
  } catch (error) {
    console.error('broadcast failed', error)
  }
}
