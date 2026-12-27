import { useState } from 'react'
import { Dialog } from '../dialog/Dialog.tsx'
import type { RoomSummary, RoomView } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { CLOSED_TEXT, moveText, watchOnly } from './joinText.ts'
import { useJoin } from './useJoin.tsx'

interface MoveQuestionProps {
  from: RoomView['room']
  you: NonNullable<RoomView['you']>
  to: RoomSummary | 'closed'
  onStay: () => void
  // The room turned out to have closed.
  onClosed: () => void
}

// Asked over your room when you open the link of another one.
export function MoveQuestion({ from, you, to, onStay, onClosed }: MoveQuestionProps) {
  const { api } = useRoom()
  const [error, setError] = useState<string | null>(null)
  const { join, joining, question } = useJoin(
    api.move,
    ({ why, text }) => {
      setError(text)
      if (why === 'closed') onClosed()
    },
    onStay,
  )
  const busy = joining !== null
  const stay = (
    <button
      type="button"
      className={`button${to === 'closed' ? ' button-primary' : ''}`}
      data-autofocus
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onStay()
      }}
    >
      Stay here
    </button>
  )

  if (question) return question
  if (to === 'closed') {
    return (
      <Dialog key="closed" title="That room isn’t open" onClose={onStay} describedBy="move-text">
        <p id="move-text" className="dialog-text">
          {CLOSED_TEXT}
        </p>
        <div className="dialog-actions">{stay}</div>
      </Dialog>
    )
  }
  return (
    <Dialog
      title={`Leave ${from.name ?? 'this room'}?`}
      onClose={() => {
        if (!busy) onStay()
      }}
      describedBy="move-text"
    >
      <p id="move-text" className="dialog-text">
        {moveText(to, you.status === 'seated')}
      </p>
      <p className="form-error" role="alert">
        {error}
      </p>
      <div className="dialog-actions">
        {stay}
        <button
          type="button"
          className="button button-primary"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return
            setError(null)
            void join(to, you.nickname)
          }}
        >
          {busy ? 'Joining…' : `Leave and ${watchOnly(to) ? 'watch' : 'join'}`}
        </button>
      </div>
    </Dialog>
  )
}
