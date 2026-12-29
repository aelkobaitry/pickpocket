import type {
  AlibiAction,
  ArrangeAction,
  ChooseAction,
  CounterAction,
  EndTurnAction,
  PickRarityAction,
  PlayAction,
  PlayerView,
} from '../game/index.js'

// Shapes of the /api/* requests and replies; server/room.ts builds its replies from these types.

export type Status = 'seated' | 'waiting' | 'watching' | 'left'

export interface PersonView {
  id: string
  nickname: string
  status: Status
  isHost: boolean
  away: boolean
  // A bot the host added in the lobby.
  kitty?: true
  // The one person no host can remove.
  madeRoom?: true
}

export interface RoomView {
  version: number
  serverNow: number
  room: {
    // Names the room's live channel; no use for getting in.
    id: string
    code: string
    name: string
    isPublic: boolean
    people: PersonView[]
    hostId: string | null
    gameNumber: number
    seatNames: Record<string, string> | null
  }
  you: { id: string; nickname: string; status: Status }
  game: PlayerView | null
}

// Set to 1 on requests from a background tab: they keep the seat but don't mark it back.
export const HIDDEN_HEADER = 'x-pickpocket-hidden'

// One line of the public list. seats counts kitties, since a kitty holds a seat.
export interface RoomSummary {
  code: string
  name: string
  host: string
  seats: number
  playing: boolean
}

// The room a host removed this browser from, as the server says it with the error 'removed'.
export interface RemovedFrom {
  code: string
  name: string
}

export interface RoomsReply {
  // The ones to sit down in first, then those playing or full.
  rooms: RoomSummary[]
  // As many rooms are open, private ones included, as there can be.
  full: boolean
  totals: Totals
}

// Who is in a room right now, private rooms included. The list shows none of it: the owner's phone
// widget reads it. Anyone can, so it never says more than these counts.
export interface Totals {
  // Seated, waiting or watching. Kitties aren't people.
  people: number
  // Rooms with one of them in it, by whether a game is running.
  games: number
  lobbies: number
}

// The live channel that carries one room's version numbers.
export function roomTopic(roomId: string): string {
  return `room:${roomId}`
}

// How long a chat message can be, and how many of a room's last ones are kept.
export const CHAT_MAX = 200
export const CHAT_KEEP = 100

export interface ChatMessage {
  // Counted from 1 in each room.
  n: number
  // Who said it, as in PersonView; they may have left since.
  by: string
  name: string
  // Said by someone without a seat.
  watching?: true
  // Where it stands among the game's log: the room's game number, and how many entries that game had.
  game: number
  line: number
  text: string
}

export interface ChatReply {
  // This person's own live channel for the chat. Whoever knows its name can listen and send on it, so
  // it goes to nobody else.
  topic: string
  // The id their own messages carry.
  you: string
  messages: ChatMessage[]
}

export interface SayReply {
  message: ChatMessage
}

export interface VersionReply {
  version: number
}

export interface JoinReply {
  token: string
  you: { id: string; status: Status }
  version: number
}

type WithoutSeat<A> = A extends unknown ? Omit<A, 'seat'> : never

// The server sets the seat from the token, so the browser never sends one.
export type ClientAction = WithoutSeat<
  | PlayAction
  | EndTurnAction
  | AlibiAction
  | CounterAction
  | ChooseAction
  | PickRarityAction
  | ArrangeAction
>
