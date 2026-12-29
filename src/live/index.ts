import type { Api } from './api.js'
import { createLiveChat } from './liveChat.js'
import type { LiveChat } from './liveChat.js'
import { createLiveRoom } from './liveRoom.js'
import type { LiveRoom, LiveView } from './liveRoom.js'
import type { Channels } from './supabaseChannel.js'

export * from './api.js'
export * from './liveChat.js'
export * from './liveRoom.js'
export * from './protocol.js'
export * from './supabaseChannel.js'
export * from './tokens.js'

export function createBrowserLiveRoom<V extends LiveView>(
  api: Api,
  channels: Channels | null,
  onError?: (error: unknown) => void,
): LiveRoom<V> {
  return createLiveRoom<V>({
    fetchView: () => api.view<V>(),
    tick: api.tick,
    heartbeat: api.heartbeat,
    subscribe: channels?.room ?? null,
    onError,
  })
}

export function createBrowserLiveChat(api: Api, channels: Channels | null): LiveChat {
  return createLiveChat({ read: api.chat, say: api.say, subscribe: channels?.chat ?? null })
}
