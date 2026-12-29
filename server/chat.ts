import { createHash } from 'node:crypto'
import type { Row, Sql } from 'postgres'
import type { ChatMessage, ChatReply } from '../src/live/protocol.js'
import { CHAT_KEEP, CHAT_MAX } from '../src/live/protocol.js'
import { broadcastChat } from './broadcast.js'
import { clock, readPeople } from './cycle.js'
import type { Auth } from './cycle.js'
import { ApiError } from './errors.js'

export const CHAT_PER_SECOND = 2
export const CHAT_PER_TEN_SECONDS = 10

// Kept: the joiners inside emoji and some scripts. Taken out: what is invisible or turns text around.
const UNSEEN =
  /[\p{Cc}\p{Cs}\p{Co}\p{Cn}\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu
// Alone these draw nothing: joiners, fillers, tags and the empty Braille pattern.
const BLANK = /[\p{Default_Ignorable_Code_Point}\u2800\s]/gu

export function cleanMessage(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > CHAT_MAX * 8) return null
  const text = raw
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(UNSEEN, '')
    .replace(/ +/g, ' ')
    .trim()
  return text.replace(BLANK, '') === '' || [...text].length > CHAT_MAX ? null : text
}

// A live channel is open to anyone who knows its name, to listen and to send. So everyone has one of
// their own for the chat, whose name comes from their token and is told to nobody else: a stranger
// can neither read a room's chat nor put words in someone's mouth.
export function chatTopic(tokenHash: Uint8Array): string {
  return `chat:${createHash('sha256').update('chat').update(tokenHash).digest('base64url')}`
}

export async function readChat(sql: Sql, auth: Auth, after: number): Promise<ChatReply> {
  const { roomId, me } = await readPeople(sql, auth)
  const rows = await sql`
    select n, person_id, nickname, watching, game_number, log_line, body from chat_messages
    where room_id = ${roomId} and n > ${after}
    order by n`.catch((error: unknown) => {
    if (isMissing(error)) return []
    throw error
  })
  return {
    topic: chatTopic(me.tokenHash!),
    you: me.id,
    messages: rows.map((row) =>
      messageOf(row, row.person_id, row.nickname, row.watching, row.body),
    ),
  }
}

export async function addMessage(sql: Sql, auth: Auth, text: string): Promise<ChatMessage> {
  const { roomId, people, me } = await readPeople(sql, auth)
  const watching = me.status !== 'seated'
  // The chat has a lock of its own, so a busy one never holds up the game. It numbers the messages,
  // and counts one person's in turn.
  const said = await sql
    .begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended(${`chat:${roomId}`}, 0))`
      const now = new Date(clock.now())
      const [said] = await tx`
        with recent as (
          select
            count(*) filter (where said_at > ${now}::timestamptz - interval '1 second') as second,
            count(*) as ten_seconds
          from chat_messages
          where room_id = ${roomId} and person_id = ${me.id}
            and said_at > ${now}::timestamptz - interval '10 seconds'
        ), said as (
          insert into chat_messages (
            room_id, n, person_id, nickname, watching, game_number, log_line, body, said_at)
          select ${roomId},
            1 + coalesce((select max(n) from chat_messages where room_id = ${roomId}), 0),
            ${me.id}, ${me.nickname}, ${watching}, r.game_number,
            coalesce((r.game->>'logStart')::int, 0) + coalesce(jsonb_array_length(r.game->'log'), 0),
            ${text}, ${now}
          from recent, rooms r
          where r.id = ${roomId} and second < ${CHAT_PER_SECOND} and ten_seconds < ${CHAT_PER_TEN_SECONDS}
          returning n, game_number, log_line
        ), dropped as (
          delete from chat_messages
          where room_id = ${roomId} and n <= (select n from said) - ${CHAT_KEEP}
        )
        select * from said`
      if (said) return said
      const [{ free }] = await tx`
        with mine as (
          select said_at from chat_messages
          where room_id = ${roomId} and person_id = ${me.id}
          order by said_at desc
          limit ${CHAT_PER_TEN_SECONDS}
        )
        select greatest(
          (select said_at + interval '1 second' from mine
            order by said_at desc offset ${CHAT_PER_SECOND - 1} limit 1),
          (select said_at + interval '10 seconds' from mine
            order by said_at desc offset ${CHAT_PER_TEN_SECONDS - 1} limit 1)
        ) as free`
      throw new ApiError(429, 'too-fast', undefined, {
        wait: Math.max(1, new Date(free).getTime() - now.getTime()),
      })
    })
    .catch((error: unknown) => {
      throw isMissing(error) ? new ApiError(503, 'busy') : error
    })
  const message = messageOf(said, me.id, me.nickname, watching, text)
  // Kitties don't read, and someone who left has no token.
  const readers = people.flatMap((p) => (p.kitty || !p.tokenHash ? [] : [chatTopic(p.tokenHash)]))
  await broadcastChat(readers, message)
  return message
}

function messageOf(
  place: Row,
  by: string,
  name: string,
  watching: boolean,
  text: string,
): ChatMessage {
  return {
    n: Number(place.n),
    by,
    name,
    ...(watching ? { watching } : {}),
    game: place.game_number,
    line: place.log_line,
    text,
  }
}

// Undefined table: the database is still on its way to this release.
function isMissing(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '42P01'
}
