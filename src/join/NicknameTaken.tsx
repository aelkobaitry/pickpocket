import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../dialog/Dialog.tsx'
import type { RoomSummary } from '../live/index.js'
import { NicknameField } from './NicknameField.tsx'
import { cleanNickname, nicknameProblem } from './joinText.ts'

interface NicknameTakenProps {
  room: Pick<RoomSummary, 'name'>
  // The nickname someone else has there.
  taken: string
  busy: boolean
  // Why the last try failed, unless this nickname is taken too.
  error: string | null
  onJoin: (nickname: string) => void
  onClose: () => void
}

export function NicknameTaken({ room, taken, busy, error, onJoin, onClose }: NicknameTakenProps) {
  const [nickname, setNickname] = useState(taken)
  const [problem, setProblem] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const found = nicknameProblem(nickname)
    setProblem(found)
    if (found) input.current?.focus()
    else onJoin(cleanNickname(nickname))
  }

  // Once a join is sent it can't be called back.
  const close = () => {
    if (!busy) onClose()
  }

  return (
    <Dialog title="Pick another nickname" onClose={close} describedBy="nickname-taken">
      <p id="nickname-taken" className="dialog-text" role="status">
        Someone in {room.name} is already called {taken}.
      </p>
      <form onSubmit={submit} noValidate aria-busy={busy}>
        <NicknameField
          id="other-nickname"
          ref={input}
          value={nickname}
          onChange={(next) => {
            setNickname(next)
            setProblem(null)
          }}
          problem={problem}
          readOnly={busy}
          enterKeyHint="go"
          autoFocus
        />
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
            {busy ? 'Joining…' : 'Join'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
