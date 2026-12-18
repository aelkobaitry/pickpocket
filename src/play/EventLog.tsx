import { useState } from 'react'
import type { LogLine } from './playText.ts'

// The newest line always shows; the rest open on request so a phone keeps its table.
export function EventLog({ lines }: { lines: LogLine[] }) {
  const [open, setOpen] = useState(false)
  if (lines.length === 0) return null
  return (
    <div className="event-log" data-open={open || undefined}>
      <ol className="event-lines" role="log" aria-label="What happened, newest first">
        {lines.map((line) => (
          <li key={line.key}>{line.text}</li>
        ))}
      </ol>
      {lines.length > 1 && (
        <button
          type="button"
          className="event-more"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        >
          {open ? 'Less' : 'More'}
        </button>
      )}
    </div>
  )
}
