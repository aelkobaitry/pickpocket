import { roomTopic } from '../src/live/protocol.js'
import type { ChatMessage } from '../src/live/protocol.js'

export const BROADCAST_EVENT = 'version'
export const CHAT_EVENT = 'chat'
export const BROADCAST_TIMEOUT_MS = 1500

export interface BroadcastConfig {
  url: string
  key: string
}

type Env = Record<string, string | undefined>

export function broadcastConfig(env: Env = process.env): BroadcastConfig | null {
  const url = env.SUPABASE_URL
  // The legacy service_role JWT is accepted on the apikey header too.
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null
}

interface Broadcast {
  topic: string
  event: string
  payload: object
}

export async function post(
  messages: Broadcast[],
  config: BroadcastConfig,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = BROADCAST_TIMEOUT_MS,
): Promise<void> {
  const response = await fetchImpl(`${config.url}/realtime/v1/api/broadcast`, {
    method: 'POST',
    // Secret keys aren't JWTs: Supabase takes them on apikey, never as a Bearer token.
    headers: { apikey: config.key, 'content-type': 'application/json' },
    body: JSON.stringify({ messages: messages.map((m) => ({ ...m, private: false })) }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`broadcast answered ${response.status}`)
}

let warnedUnset = false

// Browsers fall back to polling, so a lost broadcast only slows them down.
export function broadcastVersion(
  roomId: string,
  version: number,
  config?: BroadcastConfig | null,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const message = { topic: roomTopic(roomId), event: BROADCAST_EVENT, payload: { version } }
  return send([message], config, fetchImpl)
}

// The next message tells a browser that it missed one, but there may be none for a while, so a chat
// broadcast that failed gets a second try. Whoever got it twice sees it once.
export function broadcastChat(
  topics: readonly string[],
  message: ChatMessage,
  config?: BroadcastConfig | null,
  fetchImpl?: typeof fetch,
): Promise<void> {
  return send(
    topics.map((topic) => ({ topic, event: CHAT_EVENT, payload: message })),
    config,
    fetchImpl,
    2,
  )
}

// Never throws.
async function send(
  messages: Broadcast[],
  config: BroadcastConfig | null = broadcastConfig(),
  fetchImpl: typeof fetch = fetch,
  tries = 1,
): Promise<void> {
  if (!config) {
    // Tests and local runs have no Supabase project.
    if (process.env.VERCEL && !warnedUnset) {
      warnedUnset = true
      console.warn('broadcast skipped: SUPABASE_URL or SUPABASE_SECRET_KEY is not set')
    }
    return
  }
  for (let i = 1; i <= tries; i++) {
    try {
      return await post(messages, config, fetchImpl)
    } catch (error) {
      console.error('broadcast failed', describe(error))
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error'
}
