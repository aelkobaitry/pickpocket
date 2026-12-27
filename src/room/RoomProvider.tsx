import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { RoomContext, connectBrowser, connectionOf } from './context.ts'
import type { RoomDeps, RoomHandle } from './context.ts'

interface RoomProviderProps {
  connect?: () => RoomDeps
  children: ReactNode
}

export function RoomProvider({ connect = connectBrowser, children }: RoomProviderProps) {
  const [{ api, room, tokens }] = useState(connect)
  const state = useSyncExternalStore(room.listen, room.getState)

  const token = useSyncExternalStore(tokens.listen, tokens.get)

  // Each token is one person in one room. Without one there is no room to follow, so the room list
  // holds no live connection.
  useEffect(() => {
    if (!token) return
    room.start()
    return () => room.stop()
  }, [room, token])

  const nickname = state.view?.you?.nickname
  useEffect(() => {
    if (nickname) tokens.setNickname(nickname)
  }, [nickname, tokens])

  const handle = useMemo<RoomHandle>(
    () => ({
      view: state.view,
      status: state.channel,
      connection: connectionOf(state.view, state.channel, state.error),
      error: state.error,
      serverNow: room.serverNow,
      retry: room.refresh,
      api,
      tokens,
    }),
    [state, room, api, tokens],
  )

  return <RoomContext value={handle}>{children}</RoomContext>
}
