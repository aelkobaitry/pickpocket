import { createContext, useContext } from 'react'
import {
  ApiError,
  createApi,
  createBrowserLiveChat,
  createBrowserLiveRoom,
  createTokenStore,
  supabaseChannels,
} from '../live/index.js'
import type { Api, ChannelStatus, LiveChat, LiveRoom, RoomView, TokenStore } from '../live/index.js'

export interface RoomDeps {
  api: Api
  room: LiveRoom<RoomView>
  chat: LiveChat
  tokens: TokenStore
}

// live: views arrive on broadcast hints; polling: the channel is down or off, so views come from
// the 15 s poll and the heartbeat's version; down and busy: the last view fetch failed.
export type Connection = 'connecting' | 'live' | 'polling' | 'down' | 'busy'

export interface RoomHandle {
  view: RoomView | null
  status: ChannelStatus
  connection: Connection
  // Why the last view fetch failed, or null.
  error: unknown
  serverNow(): number
  retry(): void
  api: Api
  // On its own, so a message draws the chat again and nothing else.
  chat: LiveChat
  tokens: TokenStore
}

export const RoomContext = createContext<RoomHandle | null>(null)

export function connectBrowser(): RoomDeps {
  const tokens = createTokenStore()
  const api = createApi({
    token: tokens.get,
    setToken: tokens.set,
    clearToken: tokens.clear,
    onRemoved: tokens.remove,
    removed: () => tokens.removals().map((r) => r.token),
    onVersion: (version) => room.noteVersion(version),
  })
  const channels = supabaseChannels()
  const room = createBrowserLiveRoom<RoomView>(api, channels)
  return { api, room, chat: createBrowserLiveChat(api, channels), tokens }
}

export function connectionOf(
  view: RoomView | null,
  status: ChannelStatus,
  error: unknown = null,
): Connection {
  const trouble = troubleOf(error)
  if (trouble) return trouble
  if (!view) return 'connecting'
  return status === 'SUBSCRIBED' ? 'live' : 'polling'
}

export function useRoom(): RoomHandle {
  const room = useContext(RoomContext)
  if (!room) throw new Error('useRoom needs a RoomProvider')
  return room
}

// Neither is trouble: the token is cleared, and the room list shows.
export function troubleOf(error: unknown): 'down' | 'busy' | null {
  if (error === null || error === undefined) return null
  if (error instanceof ApiError) {
    if (error.status === 401 || error.code === 'removed') return null
    if (error.status === 503) return 'busy'
  }
  return 'down'
}
