import { ApiError } from '../live/index.js'
import type { RoomSummary } from '../live/index.js'

// Matches server/nickname.ts, which has the final say.
export const NICKNAME_MAX = 16
// Matches server/room.ts.
export const MAX_SEATS = 6

export const ROOMS_FULL =
  '20 rooms are open, and that’s the most the game can hold. Join one, or try again when one closes.'

export function cleanNickname(raw: string): string {
  return raw.normalize('NFC').trim()
}

export function nicknameProblem(raw: string): string | null {
  const nickname = cleanNickname(raw)
  const length = [...nickname].length
  if (length === 0) return 'Type a nickname first.'
  if (length > NICKNAME_MAX) {
    return `Nicknames can be at most ${NICKNAME_MAX} characters. That one has ${length}.`
  }
  if (/\p{C}/u.test(nickname)) return 'Nicknames can’t contain hidden or control characters.'
  return null
}

export function joinErrorText(error: unknown, nickname: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'bad-nickname') {
      return `That nickname can’t be used. Pick 1 to ${NICKNAME_MAX} characters with no hidden characters.`
    }
    if (error.code === 'nickname-taken') {
      return `Someone here is already called ${nickname}. Pick another nickname.`
    }
    if (error.code === 'room-not-open') return 'That room just closed.'
    if (error.code === 'too-many-rooms') return ROOMS_FULL
    if (error.code === 'room-full')
      return 'The room is full right now. Try again in a little while.'
    if (error.status === 503) return 'The table is busy. Try again in a moment.'
    if (error.status <= 500) return 'Something went wrong at the table. Try again.'
  }
  return 'Can’t reach the table. Check your connection and try again.'
}

export function leaveErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 503) {
    return 'The table is busy. Try leaving again in a moment.'
  }
  return 'Couldn’t leave: the table can’t be reached. Try again.'
}

// Someone who joins now watches until a seat frees up or the game ends.
export function watchOnly(room: RoomSummary): boolean {
  return room.playing || room.seats >= MAX_SEATS
}

// The whole row said at once, since the pips and the short words are for looking at.
export function roomLabel(room: RoomSummary): string {
  const parts = [
    `${watchOnly(room) ? 'Watch' : 'Join'} ${room.name}`,
    `host ${room.host}`,
    `${room.seats} of ${MAX_SEATS} seats taken`,
  ]
  if (room.playing) parts.push('a game is on')
  return parts.join(', ')
}
