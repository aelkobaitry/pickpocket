import type { Api } from './api.js'
import { createLiveRoom } from './liveRoom.js'
import type { LiveRoom, LiveView } from './liveRoom.js'
import { supabaseSubscribe } from './supabaseChannel.js'

export * from './api.js'
export * from './liveRoom.js'
export * from './protocol.js'
export * from './supabaseChannel.js'
export * from './tokens.js'

export function createBrowserLiveRoom<V extends LiveView>(
  api: Api,
  onError?: (error: unknown) => void,
): LiveRoom<V> {
  return createLiveRoom<V>({
    fetchView: () => api.view<V>(),
    tick: api.tick,
    heartbeat: api.heartbeat,
    subscribe: supabaseSubscribe(),
    onError,
  })
}
