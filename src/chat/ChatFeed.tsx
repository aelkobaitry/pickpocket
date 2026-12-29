import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, FormEvent, RefObject } from 'react'
import { ApiError, CHAT_MAX } from '../live/index.js'
import type { ChatMessage, LiveChat } from '../live/index.js'
import type { LogLine, LogPart } from '../play/playText.ts'
import { cardLook } from '../table/index.ts'
import './chat.css'
import { chatItems, entryOf } from './chatItems.ts'
import { sayErrorText } from './chatText.ts'
import { useChatMotion, useLinesPush } from './useChatMotion.ts'
import { useOverKeyboard } from './useOverKeyboard.ts'

// For a server that doesn't say how long.
const WAIT_MS = 3_000
// Long enough to read, however short the wait.
const REASON_MS = 3_000

interface ChatFeedProps {
  // The game's log, newest first. The server's view holds only the last few turns, so the lines
  // seen so far are kept here.
  newest: readonly LogLine[]
  chat: LiveChat
  // The room's game number, and your id in the room.
  game: number
  you: string
}

// What people say and what happens in the game, over the screen's bottom right corner. Something new
// shows for a few seconds (chat.css) and fades; the button opens all of it, and a field to write in.
export function ChatFeed({ newest, chat, game, you }: ChatFeedProps) {
  const { messages, sending, before, draft, error } = useSyncExternalStore(
    chat.listen,
    chat.getState,
  )
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const said = useRef<HTMLOListElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [lines, setLines] = useState(() => newest.toReversed())
  const lastLine = entryOf(lines.at(-1))
  const last = messages.at(-1)
  const lastSaid = last?.n ?? 0
  // Nothing up to these pops up: it was here first, or was read while the chat was open.
  const [read, setRead] = useState({ line: lastLine, said: lastSaid })
  const [open, setOpen] = useState(false)
  const wasOpen = useRef(false)
  const tooFast = error instanceof ApiError && error.code === 'too-fast' ? error : null
  const [waited, setWaited] = useState<ApiError | null>(null)
  // How long until you may send again.
  const wait = tooFast && waited !== tooFast ? (tooFast.wait ?? WAIT_MS) : null
  useOverKeyboard(root, open)

  if (entryOf(newest[0]) > lastLine) {
    setLines([...lines, ...newest.filter((line) => entryOf(line) > lastLine).toReversed()])
  }

  const items = chatItems(lines, messages, game, sending)
  const measure = useChatMotion(root, open)
  useLinesPush(list, said, open, items.at(-1)?.key)

  function toggle(next: boolean) {
    measure(next ? button.current : null)
    setRead({ line: lastLine, said: lastSaid })
    setOpen(next)
    if (!next) chat.dismiss()
  }

  useLayoutEffect(() => {
    // Back at the newest each time: closed, a list left scrolled up would hide the new ones.
    list.current!.scrollTop = 0
    if (open) {
      // On a phone the focus would bring up the keyboard, over what you may only want to read.
      const typing = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches
      ;(typing ? field : list).current?.focus({ preventScroll: true })
    } else if (wasOpen.current && document.activeElement === document.body) {
      // The field that had the focus is gone. A press elsewhere gives it to what was pressed next.
      button.current?.focus({ preventScroll: true })
    }
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    if (!tooFast) return
    const id = setTimeout(() => setWaited(tooFast), tooFast.wait ?? WAIT_MS)
    return () => clearTimeout(id)
  }, [tooFast])

  // Closed, the reason stays: your message is in the field, not in the room.
  useEffect(() => {
    if (!tooFast || !open) return
    const id = setTimeout(() => chat.dismiss(), Math.max(REASON_MS, tooFast.wait ?? WAIT_MS))
    return () => clearTimeout(id)
  }, [chat, tooFast, open])

  // What you have just said is what you want to see, wherever you had scrolled to.
  const sent = sending.at(-1)?.id ?? 0
  const mine = last?.by === you && !last.sent ? last.n : 0
  useLayoutEffect(() => {
    if (sent > 0 || mine > 0) list.current!.scrollTop = 0
  }, [sent, mine])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Held down, Enter would go on from sending to closing and opening.
      if (event.key === 'Enter' && event.repeat && root.current?.contains(event.target as Node)) {
        event.preventDefault()
      }
      // A panel over the whole table has the keys to itself.
      if (root.current?.closest('[inert]')) return
      if (open && event.key === 'Escape') {
        // Escape is for the chat alone, not for a question waiting under it.
        event.stopPropagation()
        toggle(false)
      }
      // Only when nothing has the focus, since Enter plays the card or presses the button that has.
      const idle = event.target === document.body
      if (!open && idle && event.key === 'Enter' && !event.repeat) {
        // Or the same press would go on to the field, and send.
        event.preventDefault()
        toggle(true)
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (open && !root.current?.contains(event.target as Node)) toggle(false)
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  })

  return (
    <div ref={root} className="chat" data-open={open || undefined}>
      <div ref={list} className="chat-scroll" tabIndex={open ? 0 : undefined}>
        <ol ref={said} className="chat-lines" role="log" aria-label="Chat">
          {items.map((item) =>
            item.line ? (
              <li
                key={item.key}
                className="chat-line"
                data-fresh={entryOf(item.line) > read.line || undefined}
              >
                <CardMark />
                <LineText parts={item.line.parts} />
              </li>
            ) : (
              <Said
                key={item.key}
                message={item.message}
                text={item.message?.text ?? item.sending!.text}
                mine={!item.message || item.message.by === you}
                fresh={!!item.message && item.message.n > Math.max(read.said, before)}
              />
            ),
          )}
        </ol>
      </div>
      {error !== null && (
        <p className="chat-error" role="alert">
          {sayErrorText(error)}
        </p>
      )}
      {open ? (
        <ChatWrite
          field={field}
          draft={draft}
          chat={chat}
          wait={wait}
          onDone={() => toggle(false)}
        />
      ) : (
        <button
          ref={button}
          type="button"
          className="chat-button"
          aria-expanded={false}
          onClick={() => toggle(true)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 3h14v10H9l-4 4v-4H3z" fill="currentColor" />
          </svg>
          Chat
        </button>
      )}
    </div>
  )
}

// Without a message yet, it is yours and the server hasn't answered for it.
function Said({
  message,
  text,
  mine,
  fresh,
}: {
  message?: ChatMessage
  text: string
  mine: boolean
  fresh: boolean
}) {
  return (
    <li
      className="chat-said"
      data-mine={mine || undefined}
      data-sending={!message || undefined}
      data-fresh={fresh || undefined}
    >
      {mine ? (
        <span className="visually-hidden">You: </span>
      ) : (
        <>
          <b data-who="other">
            {message!.name}
            {message!.watching && <span className="chat-watching"> (watching)</span>}:
          </b>{' '}
        </>
      )}
      {text}
    </li>
  )
}

function LineText({ parts }: { parts: readonly LogPart[] }) {
  return parts.map((part, i) => {
    if (typeof part === 'string') return part
    if ('who' in part) {
      return (
        <b key={i} data-who={part.who}>
          {part.text}
        </b>
      )
    }
    return (
      <span key={i} className="chat-card" data-rarity={cardLook(part.kind).rarity ?? undefined}>
        {part.text}
      </span>
    )
  })
}

function CardMark() {
  return (
    <svg className="chat-mark" viewBox="0 0 12 16" aria-hidden="true">
      <rect x="1" y="1" width="10" height="14" rx="1.5" fill="none" stroke="currentColor" />
      <path d="M6 5l2 3-2 3-2-3z" fill="currentColor" />
    </svg>
  )
}

interface ChatWriteProps {
  field: RefObject<HTMLInputElement | null>
  draft: string
  chat: LiveChat
  // How many ms until the server takes another message from you, or null.
  wait: number | null
  onDone(): void
}

function ChatWrite({ field, draft, chat, wait, onDone }: ChatWriteProps) {
  function submit(event: FormEvent) {
    event.preventDefault()
    // As in other games: Enter opens the chat, and Enter with nothing to say closes it.
    if (draft.trim() === '') onDone()
    else if (wait === null) void chat.send()
  }

  return (
    <form className="chat-write" onSubmit={submit} data-wait={wait !== null || undefined}>
      <input
        ref={field}
        value={draft}
        maxLength={CHAT_MAX}
        placeholder="Message the table"
        aria-label="Message the table"
        autoComplete="off"
        enterKeyHint="send"
        onChange={(event) => chat.write(event.target.value)}
      />
      {/* Pressing it keeps the focus in the field, and so a phone's keyboard up. */}
      <button
        type="submit"
        aria-disabled={wait !== null || undefined}
        onMouseDown={(event) => event.preventDefault()}
      >
        {wait !== null && (
          <i className="chat-refill" style={{ '--wait': `${wait}ms` } as CSSProperties} />
        )}
        <span>Send</span>
      </button>
    </form>
  )
}
