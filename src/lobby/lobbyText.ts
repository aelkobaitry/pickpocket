import { ApiError } from '../live/index.js'
import type { PersonView, RoomView } from '../live/index.js'
import { MAX_SEATS } from '../join/joinText.ts'

// Matches server/room.ts startGame, which has the final say.
export const MIN_PLAYERS = 2

type You = RoomView['you']

export interface LobbySummary {
  you: You
  // In the order the server lists them, which is seat order with no game running.
  seated: PersonView[]
  host: PersonView | null
  isHost: boolean
  waiting: number
  watching: number
  canStart: boolean
  blocker: string | null
  canAddKitty: boolean
}

export function describeLobby(view: RoomView, you: You): LobbySummary {
  const people = view.room.people
  const seated = people.filter((p) => p.status === 'seated')
  const host = people.find((p) => p.id === view.room.hostId) ?? null
  const isHost = host !== null && host.id === you.id
  const blocker =
    seated.length < MIN_PLAYERS
      ? `Needs ${MIN_PLAYERS} players to start, ${seated.length} seated.`
      : null
  return {
    you,
    seated,
    host,
    isHost,
    waiting: people.filter((p) => p.status === 'waiting').length,
    watching: people.filter((p) => p.status === 'watching').length,
    canStart: isHost && blocker === null,
    blocker,
    canAddKitty: isHost && seated.length < MAX_SEATS,
  }
}

export function youText({ nickname, status }: You): string {
  if (status === 'seated') return `You’re seated as ${nickname}.`
  if (status === 'waiting') return `You’re ${nickname}, in line for a seat.`
  if (status === 'watching') {
    return `You’re watching as ${nickname}. You’ll get a seat if one frees up.`
  }
  return `You’re ${nickname}.`
}

export function countsText({ seated, waiting, watching }: LobbySummary): string {
  const parts = [`${seated.length} of ${MAX_SEATS} seats taken`]
  if (waiting > 0) parts.push(`${waiting} waiting`)
  parts.push(watching === 0 ? 'nobody watching' : `${watching} watching`)
  return parts.join(' · ')
}

export function kittyErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'not-host') return 'Only the host can add or remove a kitty.'
    if (error.code === 'table-full') return 'Every seat is taken, so there’s no room for a kitty.'
    if (error.code === 'no-kitty-left') return 'Every kitty’s name is already in the room.'
    if (error.code === 'not-a-kitty') return 'That kitty has already left.'
    if (error.code === 'game-running') return 'A game has already started.'
    if (error.status === 503) return 'The table is busy. Try again in a moment.'
    if (error.status <= 500) return 'Something went wrong at the table. Try again.'
  }
  return 'The table can’t be reached. Try again.'
}

// For what the host does to the room and the people in it.
export function hostErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'not-host') return 'Only the host can do that.'
    if (error.code === 'not-seated') return 'That player has already left their seat.'
    if (error.code === 'made-the-room') return 'They made this room, so they can’t be removed.'
    if (error.code === 'game-running') return 'A game has already started.'
    if (error.status === 503) return 'The table is busy. Try again in a moment.'
    if (error.status <= 500) return 'Something went wrong at the table. Try again.'
  }
  return 'The table can’t be reached. Try again.'
}

export function removeText(nickname: string, nextInLine: boolean): string {
  const goes = `${nickname} goes back to the room list and can’t rejoin this room.`
  return nextInLine ? `${goes} The next person watching gets the seat.` : goes
}

export function backErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'not-host') return 'Only the host can take everyone back to the lobby.'
    if (error.code === 'game-running') return 'The next game has already started.'
    if (error.status === 503) return 'The table is busy. Try again in a moment.'
    if (error.status <= 500) return 'Something went wrong at the table. Try again.'
  }
  return 'The table can’t be reached. Try again.'
}

export function startErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'not-host') return 'Only the host can start the game.'
    if (error.code === 'not-enough-players') {
      return `Needs ${MIN_PLAYERS} players to start. Someone may have just left.`
    }
    if (error.code === 'game-running') return 'A game has already started.'
    if (error.code === 'bad-deck') {
      const fix = error.detail ? ` ${error.detail}` : ''
      return `The card pool can’t be dealt, so the game didn’t start.${fix}`
    }
    if (error.status === 503) return 'The table is busy. Try starting again in a moment.'
    if (error.status <= 500) return 'Something went wrong at the table. Try again.'
  }
  return 'Couldn’t start: the table can’t be reached. Try again.'
}
