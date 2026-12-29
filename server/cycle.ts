import type postgres from 'postgres'
import type { Sql, TransactionSql } from 'postgres'
import { trimLog } from '../src/game/index.js'
import type { GameState } from '../src/game/index.js'
import { broadcastVersion } from './broadcast.js'
import { ApiError } from './errors.js'
import { isKittyHash } from './kitty.js'
import {
  AWAY,
  QUIET_LOBBY,
  QUIET_PLAYING,
  applyPresence,
  draftOf,
  hasChanges,
  isDue,
  removedError,
  settle,
} from './room.js'
import type { Draft, Glance, Person, Room, Status } from './room.js'
import { hashToken } from './token.js'

export const MAX_RETRIES = 3

// Integration tests replace now to move game time without sleeping.
export const clock = { now: (): number => Date.now() }

export type Auth =
  { kind: 'joiner'; code: string } | { kind: 'required'; token: string | null; hidden?: boolean }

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
      if (!isRetryable(error)) throw await whyGone(sql, auth, error)
      if (attempt >= MAX_RETRIES) throw new ApiError(503, 'busy')
    }
  }
}

export async function readOrLock(sql: Sql, auth: Auth): Promise<CycleResult<undefined>> {
  const loaded = await sql
    .begin('isolation level repeatable read read only', async (tx) => {
      const room = await selectRoom(tx, auth, false)
      return { room, people: await selectPeople(tx, room, auth) }
    })
    .catch(async (error: unknown) => {
      throw await whyGone(sql, auth, error)
    })
  const now = clock.now()
  const me = authenticate(loaded.people, auth)
  const draft = draftOf(loaded.room, loaded.people, me?.id ?? null, hiddenOf(auth))
  applyPresence(draft, now)
  if (hasChanges(draft)) return runLocked(sql, auth, () => undefined)
  if (me) await seen(sql, me)
  return { version: loaded.room.version, draft, now, value: undefined, saved: false }
}

// For a heartbeat or a tick, which answer with the version alone. They come every few seconds from
// everyone, so the game itself is only read when it has something to do.
export async function checkIn(sql: Sql, auth: Auth): Promise<{ version: number }> {
  const loaded = await sql
    .begin('isolation level repeatable read read only', async (tx) => {
      const room = await selectGlance(tx, auth)
      return { room, people: await selectPeople(tx, room, auth) }
    })
    .catch(async (error: unknown) => {
      throw await whyGone(sql, auth, error)
    })
  const now = clock.now()
  const me = authenticate(loaded.people, auth)
  if (isDue(loaded.room.game, loaded.people, me?.id ?? null, hiddenOf(auth), now)) {
    return runLocked(sql, auth, () => undefined)
  }
  if (me) await seen(sql, me)
  return { version: loaded.room.version }
}

// Who is in the caller's room, for what never touches the game: no lock, and the game stays unread.
export async function readPeople(
  sql: Sql,
  auth: Auth,
): Promise<{ roomId: string; people: Person[]; me: Person }> {
  try {
    const [room] = await sql`
      select id, game is not null as playing from rooms where ${roomOf(sql, auth)}`
    if (!room) throw noRoom(auth)
    const people = await selectPeople(sql, { id: room.id, game: room.playing ? {} : null }, auth)
    const me = authenticate(people, auth)
    if (!me) throw noRoom(auth)
    return { roomId: room.id as string, people, me }
  } catch (error) {
    throw await whyGone(sql, auth, error)
  }
}

async function seen(sql: Sql, me: Person): Promise<void> {
  await sql`
    update people set last_seen = statement_timestamp()
    where id = ${me.id} and last_seen < statement_timestamp() - interval '5 seconds'`
}

async function lockedAttempt<T>(
  tx: TransactionSql,
  auth: Auth,
  change: Change<T>,
): Promise<CycleResult<T>> {
  const room = await selectRoom(tx, auth, true)
  const now = clock.now()
  const people = await selectPeople(tx, room, auth)
  const me = authenticate(people, auth)
  if (me) await tx`update people set last_seen = statement_timestamp() where id = ${me.id}`

  const draft = draftOf(room, people, me?.id ?? null, hiddenOf(auth))
  applyPresence(draft, now)
  const value = change(draft, now)
  settle(draft)
  if (!hasChanges(draft)) return { version: room.version, draft, now, value, saved: false }
  if (draft.people.length === 0) {
    await tx`delete from rooms where id = ${room.id}`
    return { version: room.version, draft, now, value, saved: false }
  }
  if (draft.room.game) draft.room.game = trimLog(draft.room.game)

  // Named only when they change, so everything else still saves where the columns aren't there yet.
  const listed =
    draft.room.isPublic === room.isPublic ? tx`` : tx`is_public = ${draft.room.isPublic},`
  const removed =
    draft.room.removed === room.removed ? tx`` : tx`removed = ${json(tx, draft.room.removed)},`
  const saved = await tx`
    update rooms set
      ${listed}
      ${removed}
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

// A token no room knows may be one a host sent away, whose browser then says so.
async function whyGone(sql: Sql, auth: Auth, error: unknown): Promise<unknown> {
  const hash = tokenHash(auth)
  if (!hash || !(error instanceof ApiError) || error.code !== 'unknown-token') return error
  const [room] = await sql`
    select code, name from rooms where removed ? ${hash.toString('hex')}`.catch((e: unknown) => {
    // Undefined column: the database is still on its way to this release.
    if ((e as { code?: string }).code === '42703') return []
    throw e
  })
  return room ? removedError({ code: room.code, name: room.name }) : error
}

// What this caller hears when there is no such room, or nobody is left in it.
function noRoom(auth: Auth): ApiError {
  return auth.kind === 'joiner'
    ? new ApiError(404, 'room-not-open')
    : new ApiError(401, 'unknown-token')
}

// A token is in one room at most. Looking it up locks no people row, and the person may be gone once
// the room lock is held: authenticate checks again.
function roomOf(db: Db, auth: Auth) {
  if (auth.kind === 'joiner') return db`code = ${auth.code}`
  return db`id = (select room_id from people where token_hash = ${tokenHash(auth)})`
}

async function selectRoom(db: Db, auth: Auth, lock: boolean): Promise<Room> {
  const [row] = await db`
    select * from rooms
    where ${roomOf(db, auth)} ${lock ? db`for update of rooms` : db``}`
  // Without a code it is the one room of release 2.2, on a database still on its way to this release.
  if (!row?.code) throw noRoom(auth)
  return {
    id: row.id as string,
    code: row.code as string,
    name: row.name as string,
    isPublic: row.is_public as boolean,
    removed: row.removed as string[],
    makerId: (row.maker as string | null | undefined) ?? null,
    version: Number(row.version),
    game: (row.game as GameState | null) ?? null,
    seatNames: (row.seat_names as Record<string, string> | null) ?? null,
    gameNumber: Number(row.game_number),
  }
}

// Postgres takes the few fields out, so the game never leaves the database.
async function selectGlance(
  db: Db,
  auth: Auth,
): Promise<{ id: string; version: number; game: Glance | null }> {
  const [row] = await db`
    select id, version, case when game is not null then jsonb_build_object(
      'rules', game -> 'rules',
      'phase', jsonb_build_object(
        'kind', game #> '{phase,kind}',
        'deadline', game #> '{phase,deadline}',
        'kittyAt', game #> '{phase,kittyAt}'
      ),
      'seats', (
        select coalesce(jsonb_agg(jsonb_build_object('id', s -> 'id', 'away', s -> 'away')), '[]')
        from jsonb_path_query(game, '$.seats[*]') as s
      )
    ) end as glance
    from rooms
    where ${roomOf(db, auth)}`
  if (!row) throw noRoom(auth)
  return { id: row.id, version: Number(row.version), game: row.glance }
}

async function selectPeople(
  db: Db,
  room: { id: string; game: object | null },
  auth: Auth,
): Promise<Person[]> {
  const quiet = room.game ? QUIET_PLAYING : QUIET_LOBBY
  const rows = await db`
    select id, nickname, token_hash, status, seat_order,
      last_seen < statement_timestamp() - ${AWAY}::interval as away,
      last_seen < statement_timestamp() - ${quiet}::interval as stale,
      last_seen < statement_timestamp() - ${QUIET_LOBBY}::interval as stale_in_lobby
    from people
    where room_id = ${room.id}
    order by joined_at, id`
  const people = rows.map((r) => {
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
      staleInLobby: !kitty && (r.stale_in_lobby as boolean),
      kitty,
    }
  })
  // Everyone closed the tab longer ago than the room waits, so it closed then, for them too.
  const here = (p: Person) => !p.kitty && p.status !== 'left' && !p.stale
  if (!people.some(here)) throw noRoom(auth)
  return people
}

// Null for someone joining, who has none yet.
function tokenHash(auth: Auth): Buffer | null {
  if (auth.kind === 'joiner') return null
  if (!auth.token) throw new ApiError(401, 'unknown-token')
  return hashToken(auth.token)
}

function authenticate(people: readonly Person[], auth: Auth): Person | null {
  const hash = tokenHash(auth)
  if (!hash) return null
  const me = people.find((p) => p.tokenHash !== null && hash.equals(p.tokenHash))
  if (!me) throw new ApiError(401, 'unknown-token')
  return me
}

function hiddenOf(auth: Auth): boolean {
  return auth.kind !== 'joiner' && auth.hidden === true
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
