import type { RealtimeClient } from '@supabase/realtime-js'
import type { SubscribeChat } from './liveChat.js'
import type { ChannelHandlers, Subscribe } from './liveRoom.js'
import { roomTopic } from './protocol.js'

export const VERSION_EVENT = 'version'
export const CHAT_EVENT = 'chat'

type Env = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

export function realtimeEndpoint(projectUrl: string): string {
  const base = projectUrl.endsWith('/') ? projectUrl : `${projectUrl}/`
  const endpoint = new URL('realtime/v1', base)
  endpoint.protocol = endpoint.protocol.replace('http', 'ws')
  return endpoint.href
}

export interface Channels {
  room: Subscribe
  chat: SubscribeChat
}

// The publishable (or legacy anon) key is public by design; the bundler inlines it at build time.
export function supabaseChannels(env: Env = import.meta.env): Channels | null {
  const url = text(env.VITE_SUPABASE_URL)
  const key = text(env.VITE_SUPABASE_PUBLISHABLE_KEY) ?? text(env.VITE_SUPABASE_ANON_KEY)
  if (!url || !key) return null

  // One connection carries every channel, since the plan counts the connections.
  let shared: { client: RealtimeClient; channels: number } | null = null

  function follow(
    topic: string,
    event: string,
    onPayload: (payload: unknown) => void,
    onStatus: ChannelHandlers['onStatus'],
  ): () => void {
    // removeChannel is async, so the old channel's CLOSED can arrive after a restart.
    let active = true
    let leave = () => {}
    import('@supabase/realtime-js')
      .then(({ RealtimeClient }) => {
        if (!active) return
        // The key also goes as the access token, as supabase-js sends it with no signed-in user.
        const mine = (shared ??= {
          client: new RealtimeClient(realtimeEndpoint(url!), {
            params: { apikey: key! },
            accessToken: async () => key,
          }),
          channels: 0,
        })
        mine.channels++
        // No private config: these channels are public and need no signed-in user.
        const channel = mine.client
          .channel(topic)
          .on('broadcast', { event }, (message) => {
            if (active) onPayload(message.payload)
          })
          .subscribe((status) => {
            if (active) onStatus(status)
          })
        leave = () => {
          const last = --mine.channels === 0
          // Whoever comes next connects anew, rather than on what is closing.
          if (last) shared = null
          void mine.client.removeChannel(channel).finally(() => {
            if (last) mine.client.disconnect()
          })
        }
      })
      .catch(() => {
        if (active) onStatus('CHANNEL_ERROR')
      })
    return () => {
      active = false
      leave()
    }
  }

  return {
    room: (roomId, { onVersion, onStatus }) =>
      follow(roomTopic(roomId), VERSION_EVENT, onVersion, onStatus),
    chat: (topic, { onMessage, onStatus }) => follow(topic, CHAT_EVENT, onMessage, onStatus),
  }
}
