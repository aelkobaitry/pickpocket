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
}

export interface RoomView {
  version: number
  serverNow: number
  room: {
    // Names the room's live channel; no use for getting in.
    id: string
    people: PersonView[]
    hostId: string | null
    gameNumber: number
    seatNames: Record<string, string> | null
  }
  you: { id: string; nickname: string; status: Status } | null
  game: PlayerView | null
}

// Set to 1 on requests from a background tab: they keep the seat but don't mark it back.
export const HIDDEN_HEADER = 'x-pickpocket-hidden'

// The live channel that carries one room's version numbers.
export function roomTopic(roomId: string): string {
  return `room:${roomId}`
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
