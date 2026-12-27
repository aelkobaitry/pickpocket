import type { Sql, TransactionSql } from 'postgres'
import type { RoomSummary, RoomsReply } from '../src/live/protocol.js'
import { MAIN_ROOM } from './cycle.js'
import { ApiError } from './errors.js'
import { KITTY_MARK } from './kitty.js'
import { MAX_SEATS, hostId } from './room.js'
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

// A room is open while a person in it was seen in the last 2 minutes. When everyone closed the tab no
// request comes to close it, so the list and the count leave it out and the next create deletes it.
function open(db: Sql | TransactionSql) {
  return db`exists (
    select from people p
    where p.room_id = rooms.id
      and substring(p.token_hash from 1 for ${KITTY_MARK.length}::int) <> ${KITTY_MARK}
      and p.last_seen >= statement_timestamp() - interval '2 minutes'
  )`
}

export async function createRoom(
  sql: Sql,
  creator: Creator,
  pick?: (n: number) => number,
): Promise<{ version: number }> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${CREATE_LOCK})`
    // Two statements: the second sees whoever got in while the first waited for the room.
    await tx`select from rooms where id <> ${MAIN_ROOM} and not ${open(tx)} for update of rooms`
    await tx`delete from rooms where id <> ${MAIN_ROOM} and not ${open(tx)}`
    const rooms = await tx`select code, name from rooms where id <> ${MAIN_ROOM}`
    if (rooms.length >= MAX_ROOMS) throw new ApiError(409, 'too-many-rooms')
    const id = crypto.randomUUID()
    const code = newRoomCode(new Set(rooms.map((r) => r.code as string)), pick)
    const name = newRoomName(
      creator.nickname,
      rooms.map((r) => r.name as string),
    )
    const [room] = await tx`
      insert into rooms (id, code, name, version) values (${id}, ${code}, ${name}, 1)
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
  const { rooms, seated } = await sql.begin(
    'isolation level repeatable read read only',
    async (tx) => ({
      rooms: await tx`
        select id, code, name, is_public, coalesce(game #>> '{phase,kind}', 'over') <> 'over' as playing
        from rooms
        where id <> ${MAIN_ROOM} and ${open(tx)}
        order by created_at, id`,
      seated: await tx<(Seat & { roomId: string; nickname: string })[]>`
        select room_id as "roomId", id, nickname, status, seat_order::int as "seatOrder",
          substring(token_hash from 1 for ${KITTY_MARK.length}::int) = ${KITTY_MARK} as kitty,
          last_seen < statement_timestamp() - interval '20 seconds' as away
        from people
        where status = 'seated'`,
    }),
  )
  const summaries = rooms
    .filter((room) => room.is_public)
    .flatMap((room): RoomSummary[] => {
      const people = seated.filter((p) => p.roomId === room.id)
      const first = hostId(people)
      const host = people.find((p) => p.id === first)
      if (!host) return []
      return [
        {
          code: room.code,
          name: room.name,
          host: host.nickname,
          seats: people.length,
          playing: room.playing,
        },
      ]
    })
  const joinable = (room: RoomSummary) => !room.playing && room.seats < MAX_SEATS
  // The sort is stable, so rooms that tie stay oldest first.
  summaries.sort(
    (a, b) => Number(joinable(b)) - Number(joinable(a)) || (joinable(a) ? b.seats - a.seats : 0),
  )
  return { rooms: summaries, full: rooms.length >= MAX_ROOMS }
}
