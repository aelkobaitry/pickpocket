import { Timer, defaultTimers, documentVisibility } from './liveRoom.js'
import type { ChannelHandlers, Timers, Visibility } from './liveRoom.js'
import { CHAT_KEEP } from './protocol.js'
import type { ChatMessage, ChatReply, SayReply } from './protocol.js'

export const CHAT_POLL_MS = 5_000
export const CHAT_RETRY_MS = 15_000

export interface ChatHandlers {
  onMessage(payload: unknown): void
  onStatus: ChannelHandlers['onStatus']
}

export type SubscribeChat = (topic: string, handlers: ChatHandlers) => () => void

export interface LiveChatOptions {
  read(after: number): Promise<ChatReply>
  say(text: string): Promise<SayReply>
  // Null when Realtime isn't configured: the chat then lives on polls.
  subscribe: SubscribeChat | null
  timers?: Timers
  visibility?: Visibility | null
}

export interface ChatState {
  // The last ones, oldest first.
  messages: readonly ChatMessage[]
  // The number of the last one said before this browser came.
  before: number
}

export interface LiveChat {
  start(): void
  stop(): void
  getState(): ChatState
  listen(listener: () => void): () => void
  // Throws the ApiError of a message the server didn't take.
  say(text: string): Promise<void>
  // What is typed and not sent, kept while the lobby makes way for a game.
  draft(): string
  setDraft(text: string): void
}

const EMPTY: ChatState = { messages: [], before: 0 }

// What is said in the room, apart from its view: messages come over a channel of this person's own.
// One that got lost shows as a gap in the numbers, and is asked for.
export function createLiveChat(options: LiveChatOptions): LiveChat {
  const visibility = options.visibility === undefined ? documentVisibility() : options.visibility
  const poll = new Timer(options.timers ?? defaultTimers)
  const listeners = new Set<() => void>()

  let state = EMPTY
  let draft = ''
  let running = false
  // Replies to a room left meanwhile must not count.
  let generation = 0
  // Every message up to this number is here, or was dropped as too old; null until the first reply.
  let upTo: number | null = null
  let loading = false
  let wanted = false
  let subscribed = false
  let followed: { topic: string; leave: () => void } | null = null
  let unwatch = () => {}

  const current = (gen: number) => running && gen === generation

  function emit(next: ChatState): void {
    state = next
    for (const listener of listeners) listener()
  }

  function add(found: readonly ChatMessage[], before = state.before): void {
    const fresh = found.filter((m) => !state.messages.some((had) => had.n === m.n))
    if (fresh.length === 0 && before === state.before) return
    const messages = [...state.messages, ...fresh].sort((a, b) => a.n - b.n).slice(-CHAT_KEEP)
    emit({ messages, before })
  }

  function receive(message: ChatMessage): void {
    add([message])
    if (upTo !== null && message.n <= upTo + 1) upTo = Math.max(upTo, message.n)
    else load()
  }

  function load(): void {
    if (!running) return
    if (loading) {
      wanted = true
      return
    }
    poll.clear()
    loading = true
    wanted = false
    const gen = generation
    let next = CHAT_POLL_MS
    options
      .read(upTo ?? 0)
      .then(({ topic, messages }) => {
        if (!current(gen)) return
        const last = Math.max(upTo ?? 0, ...messages.map((m) => m.n))
        add(messages, upTo === null ? last : undefined)
        upTo = last
        follow(topic)
      })
      .catch(() => {
        // An answer of 401 has already ended this room; anything else may pass.
        next = CHAT_RETRY_MS
      })
      .finally(() => {
        if (!current(gen)) return
        loading = false
        if (wanted) load()
        else if (!subscribed || next === CHAT_RETRY_MS) wait(next)
      })
  }

  function wait(ms: number): void {
    poll.set(ms, () => {
      // Showing the tab asks again.
      if (!visibility?.hidden()) load()
    })
  }

  function follow(topic: string): void {
    if (!options.subscribe || followed?.topic === topic) return
    followed?.leave()
    const mine = { topic, leave: () => {} }
    followed = mine
    subscribed = false
    const live = () => followed === mine
    mine.leave = options.subscribe(topic, {
      onMessage: (payload) => {
        if (live() && isMessage(payload)) receive(payload)
      },
      onStatus: (status) => {
        if (!live()) return
        subscribed = status === 'SUBSCRIBED'
        // What was said while the channel was down is lost.
        if (subscribed) load()
        else if (!loading && !poll.pending) wait(CHAT_POLL_MS)
      },
    })
  }

  return {
    start() {
      if (running) return
      running = true
      generation++
      unwatch =
        visibility?.onChange(() => {
          if (!visibility.hidden()) load()
        }) ?? unwatch
      load()
    },
    stop() {
      if (!running) return
      running = false
      generation++
      loading = false
      subscribed = false
      upTo = null
      poll.clear()
      unwatch()
      followed?.leave()
      followed = null
      draft = ''
      emit(EMPTY)
    },
    getState: () => state,
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    draft: () => draft,
    setDraft(text) {
      draft = text
    },
    async say(text) {
      const gen = generation
      const { message } = await options.say(text)
      if (current(gen)) receive(message)
    },
  }
}

function isMessage(payload: unknown): payload is ChatMessage {
  const message = payload as Partial<ChatMessage> | null
  return (
    typeof message?.n === 'number' &&
    typeof message.text === 'string' &&
    typeof message.name === 'string'
  )
}
