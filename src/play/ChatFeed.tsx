import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LogLine } from './playText.ts'

const orderOf = (line: LogLine | undefined) => (line ? Number(line.key) : -1)

// What happens in the game, as a chat over the table's bottom right corner. A new line shows for a
// few seconds (play.css) and fades; pressing the box, where messages will be typed one day, opens
// every line. `newest` comes newest first, as the server's view holds only the last few turns, so
// the lines seen so far are kept here.
export function ChatFeed({ newest }: { newest: readonly LogLine[] }) {
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLButtonElement>(null)
  const [lines, setLines] = useState(() => newest.toReversed())
  // Lines up to this one never pop up: they were here first, or were read while the chat was open.
  const [read, setRead] = useState(() => orderOf(newest[0]))
  const [open, setOpen] = useState(false)

  const last = orderOf(lines.at(-1))
  if (orderOf(newest[0]) > last) {
    setLines([...lines, ...newest.filter((line) => orderOf(line) > last).toReversed()])
  }

  function toggle(next: boolean) {
    setRead(last)
    setOpen(next)
  }

  // Back at the newest line each time: closed, a list left scrolled up would hide the new ones.
  useLayoutEffect(() => {
    list.current!.scrollTop = 0
  }, [open])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // A panel over the whole table has the keys to itself.
      if (root.current?.closest('[inert]')) return
      if (open && event.key === 'Escape') {
        // Escape is for the chat alone, not for a question waiting under it.
        event.stopPropagation()
        if (list.current?.contains(document.activeElement)) box.current?.focus()
        toggle(false)
      }
      // Only when nothing has the focus, since Enter plays the card or presses the button that has.
      const idle = event.target === document.body
      if (!open && idle && event.key === 'Enter' && !event.repeat) {
        // Or the same press would go on to the box, and close it again.
        event.preventDefault()
        box.current?.focus()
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
        <ol className="chat-lines" role="log" aria-label="What happened">
          {lines.map((line) => (
            <li key={line.key} data-fresh={orderOf(line) > read || undefined}>
              {line.text}
            </li>
          ))}
        </ol>
      </div>
      <button
        ref={box}
        type="button"
        className="chat-box"
        aria-expanded={open}
        title={open ? 'Close the chat' : 'See everything that happened'}
        onClick={() => toggle(!open)}
      >
        Chat is coming soon
      </button>
    </div>
  )
}
