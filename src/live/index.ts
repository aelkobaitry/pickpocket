import { createApi } from './api.js'
import { createLiveRoom } from './liveRoom.js'
import type { LiveRoom, LiveView } from './liveRoom.js'
import { supabaseSubscribe } from './supabaseChannel.js'

export * from './api.js'
export * from './liveRoom.js'
export * from './supabaseChannel.js'

export function createBrowserLiveRoom<V extends LiveView>(
  token: () => string | null,
  onError?: (error: unknown) => void,
): LiveRoom<V> {
  const api = createApi({ token })
  return createLiveRoom<V>({
    fetchView: () => api.view<V>(),
    tick: api.tick,
    heartbeat: api.heartbeat,
    subscribe: supabaseSubscribe(),
    onError,
  })
}
