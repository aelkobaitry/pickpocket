import { useState } from 'react'
import { useRoom } from './context.ts'
import type { Connection } from './context.ts'

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: 'Connecting to the table…',
  live: 'Connected',
  polling: 'Connected (checking every few seconds)',
  down: 'Can’t reach the table. Check your connection.',
  busy: 'The table is busy right now.',
}

export function ConnectionLine() {
  const { connection, error, retry } = useRoom()
  const [retriedFor, setRetriedFor] = useState<unknown>(undefined)
  const trouble = connection === 'down' || connection === 'busy'
  // A failed retry brings a new error, which turns the button back on.
  const retrying = trouble && retriedFor === error
  return (
    <div className="connection">
      <p role="status" data-connection={connection}>
        {CONNECTION_TEXT[connection]}
      </p>
      {trouble && (
        <button
          type="button"
          className="button"
          disabled={retrying}
          onClick={() => {
            setRetriedFor(error)
            retry()
          }}
        >
          {retrying ? 'Trying again…' : 'Try again'}
        </button>
      )}
    </div>
  )
}
