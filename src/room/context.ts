import { createContext, useContext } from 'react'
import { ApiError, createApi, createBrowserLiveRoom, createTokenStore } from '../live/index.js'
import type { Api, ChannelStatus, LiveRoom, RoomView, TokenStore } from '../live/index.js'

export interface RoomDeps {
  api: Api
  room: LiveRoom<RoomView>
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
  // Fetches the view now, for a retry button.
  retry(): void
  api: Api
  tokens: TokenStore
}

export const RoomContext = createContext<RoomHandle | null>(null)

export function connectBrowser(): RoomDeps {
  const tokens = createTokenStore()
  const api = createApi({
    token: tokens.get,
    setToken: tokens.set,
    clearToken: tokens.clear,
    onVersion: (version) => room.noteVersion(version),
  })
  const room = createBrowserLiveRoom<RoomView>(api)
  return { api, room, tokens }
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

// A 401 is not trouble: the token is cleared and the view refetched as a watcher.
export function troubleOf(error: unknown): 'down' | 'busy' | null {
  if (error === null || error === undefined) return null
  if (error instanceof ApiError) {
    if (error.status === 401) return null
    if (error.status === 503) return 'busy'
  }
  return 'down'
}
