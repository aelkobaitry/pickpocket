import type { Sql, TransactionSql } from 'postgres'
import type { RoomSummary, RoomsReply, Totals } from '../src/live/protocol.js'
import { ApiError } from './errors.js'
import { KITTY_MARK } from './kitty.js'
import { AWAY, MAX_SEATS, QUIET_LOBBY, QUIET_PLAYING, hostId } from './room.js'
import type { Seat } from './room.js'
import { newRoomCode, newRoomName } from './roomCode.js'

// Six players in each leave 80 of the free plan's 200 live connections for people watching.
export const MAX_ROOMS = 20

// Any number no other advisory lock uses; it makes the people creating rooms take turns.
export const CREATE_LOCK = 7_425_625

export interface Creator {
  id: string
  nickname: string
  tokenHash: Uint8Array
}

// Leaves out kitties, and whoever left a running game: their row has no token.
function isPerson(db: Sql | TransactionSql) {
  return db`substring(p.token_hash from 1 for ${KITTY_MARK.length}::int) <> ${KITTY_MARK}`
}

// A room is open while it still waits for a person in it. When everyone closed the tab no request comes
// to close it, so the list and the count leave it out and the next create deletes it.
function open(db: Sql | TransactionSql) {
  const seenWithin = (quiet: string) => db`exists (
    select from people p
    where p.room_id = rooms.id
      and ${isPerson(db)}
      and p.last_seen >= statement_timestamp() - ${quiet}::interval
  )`
  return db`(${seenWithin(QUIET_PLAYING)} or rooms.game is null and ${seenWithin(QUIET_LOBBY)})`
}

export async function createRoom(
  sql: Sql,
  creator: Creator,
  isPublic = true,
  pick?: (n: number) => number,
): Promise<{ version: number }> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${CREATE_LOCK})`
    // Two statements: the second sees whoever got in while the first waited for the room.
    await tx`select from rooms where not ${open(tx)} for update of rooms`
    await tx`delete from rooms where not ${open(tx)}`
    const rooms = await tx`select code, name from rooms`
    if (rooms.length >= MAX_ROOMS) throw new ApiError(409, 'too-many-rooms')
    const id = crypto.randomUUID()
    const code = newRoomCode(new Set(rooms.map((r) => r.code as string)), pick)
    const name = newRoomName(
      creator.nickname,
      rooms.map((r) => r.name as string),
    )
    const [room] = await tx`
      insert into rooms (id, code, name, is_public, maker, version)
      values (${id}, ${code}, ${name}, ${isPublic}, ${creator.id}, 1)
      returning version`
    await tx`
      insert into people (id, room_id, nickname, token_hash, status, seat_order)
      values (${creator.id}, ${id}, ${creator.nickname}, ${Buffer.from(creator.tokenHash)},
        'seated', nextval('people_seat_order_seq'))`
    return { version: Number(room.version) }
  })
}

// Never reads a whole game: this is asked for every few seconds by everyone on the list.
export async function listRooms(sql: Sql): Promise<RoomsReply> {
  const rooms = await openRooms(sql, null)
  const summaries = rooms.filter((room) => room.isPublic).flatMap((room) => room.summary)
  const joinable = (room: RoomSummary) => !room.playing && room.seats < MAX_SEATS
  // The sort is stable, so rooms that tie stay oldest first.
  summaries.sort(
    (a, b) => Number(joinable(b)) - Number(joinable(a)) || (joinable(a) ? b.seats - a.seats : 0),
  )
  return { rooms: summaries, full: rooms.length >= MAX_ROOMS, totals: totalsOf(rooms) }
}

function totalsOf(rooms: readonly { playing: boolean; here: number }[]): Totals {
  const live = rooms.filter((room) => room.here > 0)
  const games = live.filter((room) => room.playing).length
  const people = live.reduce((sum, room) => sum + room.here, 0)
  return { people, games, lobbies: live.length - games }
}

export async function findRoom(sql: Sql, code: string): Promise<RoomSummary> {
  const room = (await openRooms(sql, code)).flatMap(({ summary }) => summary).at(0)
  if (!room) throw new ApiError(404, 'room-not-open')
  return room
}

// Every open room, oldest first, or only the one with this code. The summary is empty for a room nobody
// sits in, which only lasts until its next request seats someone.
async function openRooms(sql: Sql, code: string | null) {
  const { rooms, seated } = await sql.begin(
    'isolation level repeatable read read only',
    async (tx) => ({
      rooms: await tx`
        select id, code, name, is_public, coalesce(game #>> '{phase,kind}', 'over') <> 'over' as playing,
          (select count(*)::int from people p
            where p.room_id = rooms.id and ${isPerson(tx)}
              and p.last_seen >= statement_timestamp() - ${AWAY}::interval) as here
        from rooms
        where ${open(tx)} ${code === null ? tx`` : tx`and code = ${code}`}
        order by created_at, id`,
      seated: await tx<(Seat & { roomId: string; nickname: string })[]>`
        select room_id as "roomId", id, nickname, status, seat_order::int as "seatOrder",
          substring(token_hash from 1 for ${KITTY_MARK.length}::int) = ${KITTY_MARK} as kitty,
          last_seen < statement_timestamp() - ${AWAY}::interval as away
        from people
        where status = 'seated'
          ${code === null ? tx`` : tx`and room_id in (select id from rooms where code = ${code})`}`,
    }),
  )
  return rooms.map((room) => {
    const people = seated.filter((p) => p.roomId === room.id)
    const first = hostId(people)
    const host = people.find((p) => p.id === first)
    const summary: RoomSummary[] = host
      ? [
          {
            code: room.code,
            name: room.name,
            host: host.nickname,
            seats: people.length,
            playing: room.playing,
          },
        ]
      : []
    return {
      isPublic: room.is_public as boolean,
      playing: room.playing as boolean,
      here: room.here as number,
      summary,
    }
  })
}
