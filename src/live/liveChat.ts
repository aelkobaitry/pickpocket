import { ApiError } from './api.js'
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

// A message, and which of the ones sent from here it is, so it stays the same line on the screen.
export type ShownMessage = ChatMessage & { sent?: number }

export interface Sending {
  id: number
  text: string
}

export interface ChatState {
  // The last ones, oldest first.
  messages: readonly ShownMessage[]
  // Yours that the server has not answered for yet, oldest first.
  sending: readonly Sending[]
  // The number of the last one said before this browser came.
  before: number
  // What is written and not sent. It outlives the box, which closes, and goes with the lobby when a
  // game starts.
  draft: string
  // Why the last message didn't go, or null.
  error: unknown
}

export interface LiveChat {
  start(): void
  stop(): void
  getState(): ChatState
  listen(listener: () => void): () => void
  write(text: string): void
  // Sends the draft. One that doesn't go comes back, before whatever is being written by then.
  send(): Promise<void>
  // The reason has been read.
  dismiss(): void
}

const EMPTY: ChatState = { messages: [], sending: [], before: 0, draft: '', error: null }

// What is said in the room, apart from its view: messages come over a channel of this person's own.
// One that got lost shows as a gap in the numbers, and is asked for.
export function createLiveChat(options: LiveChatOptions): LiveChat {
  const visibility = options.visibility === undefined ? documentVisibility() : options.visibility
  const poll = new Timer(options.timers ?? defaultTimers)
  const listeners = new Set<() => void>()

  let state = EMPTY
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
  let you: string | null = null
  // A message sent after this number whose answer got lost: it may be in the room all the same.
  let unsure: { text: string; after: number } | null = null
  // Those of yours that the server has answered for, so none of them is taken for the lost one.
  const answered = new Set<number>()
  let sent = 0
  // What has come back unsent: the start of the draft, unless it was changed since.
  let back = ''
  // The number of the last message here as each one was sent: it can only come after that.
  const sentAfter = new Map<number, number>()

  const current = (gen: number) => running && gen === generation

  function emit(next: Partial<ChatState>): void {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }

  function add(found: readonly ChatMessage[], before = state.before): void {
    const fresh = found.filter((m) => !state.messages.some((had) => had.n === m.n))
    if (fresh.length === 0 && before === state.before) return
    let { sending } = state
    // The first answer is what was here already, and none of it is what you are sending now.
    const history = upTo === null
    // The channel can bring your own message before the answer to it.
    const shown = fresh.map((m): ShownMessage => {
      const mine = sending.find(
        ({ id, text }) => !history && m.by === you && m.text === text && m.n > sentAfter.get(id)!,
      )
      if (!mine) return m
      sending = sending.filter((s) => s !== mine)
      return { ...m, sent: mine.id }
    })
    const messages = [...state.messages, ...shown].sort((a, b) => a.n - b.n).slice(-CHAT_KEEP)
    emit({ messages, before, sending })
    recognise()
  }

  // The message whose answer got lost, here after all: it needs no sending again.
  function recognise(): void {
    if (!unsure) return
    const { text, after } = unsure
    const lost = state.messages.some(
      (m) => m.by === you && m.text === text && m.n > after && !answered.has(m.n),
    )
    if (!lost) return
    unsure = null
    back = ''
    const { draft } = state
    emit({
      error: null,
      draft: `${draft} `.startsWith(`${text} `) ? draft.slice(text.length + 1) : draft,
    })
  }

  function giveBack(text: string): string {
    const { draft } = state
    const kept = draft.startsWith(back) ? back : ''
    const rest = draft.slice(kept.length)
    back = kept ? `${kept} ${text}` : text
    return rest && !rest.startsWith(' ') ? `${back} ${rest}` : back + rest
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
      .then((reply) => {
        if (!current(gen)) return
        const { topic, messages } = reply
        you = reply.you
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
      answered.clear()
      sentAfter.clear()
      poll.clear()
      unwatch()
      followed?.leave()
      followed = null
      unsure = null
      back = ''
      emit(EMPTY)
    },
    getState: () => state,
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    write: (draft) => emit({ draft }),
    dismiss() {
      if (state.error !== null) emit({ error: null })
    },
    async send() {
      // As the server will keep it.
      const text = state.draft.normalize('NFC').replace(/\s+/gu, ' ').trim()
      if (text === '') return
      const gen = generation
      const after = state.messages.at(-1)?.n ?? 0
      const id = ++sent
      const settle = () => {
        sentAfter.delete(id)
        return state.sending.filter((s) => s.id !== id)
      }
      sentAfter.set(id, after)
      unsure = null
      back = ''
      emit({ draft: '', error: null, sending: [...state.sending, { id, text }] })
      try {
        const { message } = await options.say(text)
        if (!current(gen)) return
        answered.add(message.n)
        you = message.by
        receive(message)
        emit({ sending: settle() })
      } catch (error) {
        if (!current(gen)) return
        emit({ error, draft: giveBack(text), sending: settle() })
        if (error instanceof ApiError) return
        unsure = { text, after }
        recognise()
        load()
      }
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
