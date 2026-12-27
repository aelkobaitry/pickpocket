import { useState } from 'react'
import { Dialog } from '../dialog/Dialog.tsx'

const CHOICES = [
  { isPublic: true, title: 'Public', about: 'Anyone can find it in the list and join.' },
  { isPublic: false, title: 'Private', about: 'Hidden. People need the code or the link.' },
]

interface CreateRoomProps {
  nickname: string
  busy: boolean
  error: string | null
  onCreate: (isPublic: boolean) => void
  onClose: () => void
}

export function CreateRoom({ nickname, busy, error, onCreate, onClose }: CreateRoomProps) {
  const [picked, setPicked] = useState(true)
  // Once it is sent it can't be called back.
  const close = () => {
    if (!busy) onClose()
  }
  return (
    <Dialog title="Create a room" onClose={close} describedBy="create-name">
      <p id="create-name" className="dialog-text">
        It’s called {nickname}’s room.
      </p>
      <form
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) onCreate(picked)
        }}
      >
        <fieldset className="create-choices">
          <legend className="visually-hidden">Who can join</legend>
          {CHOICES.map(({ isPublic, title, about }) => (
            <label key={title} className="create-choice">
              <input
                type="radio"
                name="who"
                checked={picked === isPublic}
                data-autofocus={picked === isPublic || undefined}
                onChange={() => {
                  if (!busy) setPicked(isPublic)
                }}
              />
              <span>
                <b>{title}</b>
                <span>{about}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="form-error" role="alert">
          {error}
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="button"
            aria-disabled={busy || undefined}
            onClick={close}
          >
            Cancel
          </button>
          <button type="submit" className="button button-primary" aria-disabled={busy || undefined}>
            {busy ? 'Creating…' : 'Create room'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
