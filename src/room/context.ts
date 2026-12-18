import { createContext, useContext } from 'react'
import { createApi, createBrowserLiveRoom, createTokenStore } from '../live/index.js'
import type { Api, ChannelStatus, LiveRoom, RoomView, TokenStore } from '../live/index.js'

export interface RoomDeps {
  api: Api
  room: LiveRoom<RoomView>
  tokens: TokenStore
}

// live: views arrive on broadcast hints; polling: the channel is down or off, so views come from
// the 15 s poll and the heartbeat's version.
export type Connection = 'connecting' | 'live' | 'polling'

export interface RoomHandle {
  view: RoomView | null
  status: ChannelStatus
  connection: Connection
  serverNow(): number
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

export function connectionOf(view: RoomView | null, status: ChannelStatus): Connection {
  if (!view) return 'connecting'
  return status === 'SUBSCRIBED' ? 'live' : 'polling'
}

export function useRoom(): RoomHandle {
  const room = useContext(RoomContext)
  if (!room) throw new Error('useRoom needs a RoomProvider')
  return room
}
