import { createClient } from '@supabase/supabase-js'
import type { Subscribe } from './liveRoom.js'

export const ROOM_TOPIC = 'room:main'
export const VERSION_EVENT = 'version'

type Env = Record<string, unknown>

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)

// The publishable (or legacy anon) key is public by design; the bundler inlines it at build time.
export function supabaseSubscribe(env: Env = import.meta.env): Subscribe | null {
  const url = text(env.VITE_SUPABASE_URL)
  const key = text(env.VITE_SUPABASE_PUBLISHABLE_KEY) ?? text(env.VITE_SUPABASE_ANON_KEY)
  if (!url || !key) return null
  return ({ onVersion, onStatus }) => {
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
    // No private config: room:main is a public channel that needs no signed-in user.
    const channel = client
      .channel(ROOM_TOPIC)
      .on('broadcast', { event: VERSION_EVENT }, (message) => onVersion(message.payload))
      .subscribe((status) => onStatus(status))
    return () => {
      void client.removeChannel(channel)
    }
  }
}
