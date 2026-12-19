import { ApiError } from '../live/index.js'
import type { PersonView, RoomView, Status } from '../live/index.js'

// Matches server/nickname.ts, which has the final say.
export const NICKNAME_MAX = 16
// Matches server/room.ts.
export const MAX_SEATS = 6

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

export interface TableSummary {
  gameOn: boolean
  // In seat order during a game, including players who left and are played by a bot.
  players: PersonView[]
  onlookers: number
  // The status the server will give someone who joins now (server/room.ts addPerson).
  outcome: Exclude<Status, 'left'>
}

export function describeTable(view: RoomView): TableSummary {
  const gameOn = view.game !== null && view.game.phase.kind !== 'over'
  const people = view.room.people
  const count = (...statuses: Status[]) => people.filter((p) => statuses.includes(p.status)).length
  const players = people.filter((p) =>
    gameOn ? p.status === 'seated' || p.status === 'left' : p.status === 'seated',
  )
  const outcome = gameOn
    ? count('seated', 'waiting') < MAX_SEATS
      ? 'waiting'
      : 'watching'
    : count('seated') < MAX_SEATS
      ? 'seated'
      : 'watching'
  return { gameOn, players, onlookers: count('waiting', 'watching'), outcome }
}
