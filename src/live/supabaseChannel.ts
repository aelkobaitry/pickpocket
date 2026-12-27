import type { Subscribe } from './liveRoom.js'
import { roomTopic } from './protocol.js'

export const VERSION_EVENT = 'version'

type Env = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

export function realtimeEndpoint(projectUrl: string): string {
  const base = projectUrl.endsWith('/') ? projectUrl : `${projectUrl}/`
  const endpoint = new URL('realtime/v1', base)
  endpoint.protocol = endpoint.protocol.replace('http', 'ws')
  return endpoint.href
}

// The publishable (or legacy anon) key is public by design; the bundler inlines it at build time.
export function supabaseSubscribe(env: Env = import.meta.env): Subscribe | null {
  const url = text(env.VITE_SUPABASE_URL)
  const key = text(env.VITE_SUPABASE_PUBLISHABLE_KEY) ?? text(env.VITE_SUPABASE_ANON_KEY)
  if (!url || !key) return null
  return (roomId, { onVersion, onStatus }) => {
    // removeChannel is async, so the old channel's CLOSED can arrive after a restart.
    let active = true
    let leave = () => {}
    import('@supabase/realtime-js')
      .then(({ RealtimeClient }) => {
        if (!active) return
        // The key also goes as the access token, as supabase-js sends it with no signed-in user.
        const client = new RealtimeClient(realtimeEndpoint(url), {
          params: { apikey: key },
          accessToken: async () => key,
        })
        // No private config: a room's channel is public and needs no signed-in user.
        const channel = client
          .channel(roomTopic(roomId))
          .on('broadcast', { event: VERSION_EVENT }, (message) => {
            if (active) onVersion(message.payload)
          })
          .subscribe((status) => {
            if (active) onStatus(status)
          })
        leave = () => {
          void client.removeChannel(channel).finally(() => client.disconnect())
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
}
