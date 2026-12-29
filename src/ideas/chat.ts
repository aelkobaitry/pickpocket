import type { ChatMessage, ChatState, LiveChat } from '../live/index.js'

export interface DrivenChat extends LiveChat {
  push(next: Partial<ChatState>): void
  add(by: string, name: string, text: string): void
}

// A chat that only does what an example tells it. `onSend` stands for the server.
export function quietChat(
  first: readonly ChatMessage[] = [],
  onSend: (text: string, chat: DrivenChat) => void = () => {},
): DrivenChat {
  let state: ChatState = { messages: first, before: first.length, draft: '', error: null }
  const listeners = new Set<() => void>()
  const push = (next: Partial<ChatState>) => {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  const chat: DrivenChat = {
    push,
    add(by, name, text) {
      const n = (state.messages.at(-1)?.n ?? 0) + 1
      push({ messages: [...state.messages, { n, by, name, game: 1, line: 999, text }] })
    },
    start() {},
    stop() {},
    getState: () => state,
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    write: (draft) => push({ draft }),
    async send() {
      const text = state.draft
      push({ draft: '', error: null })
      onSend(text, chat)
    },
    dismiss: () => push({ error: null }),
  }
  return chat
}
