import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Dialog } from '../dialog/Dialog.tsx'

interface EnterCodeProps {
  typed: string
  busy: boolean
  // Why the last code didn't work.
  error: string | null
  onEnter: (code: string) => void
  onType: (typed: string) => void
  onClose: () => void
}

export function EnterCode({ typed, busy, error, onEnter, onType, onClose }: EnterCodeProps) {
  const [empty, setEmpty] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const problem = empty ? 'Type the code first.' : error

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    input.current?.focus()
    const code = typed.replace(/[\s-]/g, '').toUpperCase()
    setEmpty(code === '')
    if (code !== '') onEnter(code)
  }

  const close = () => {
    if (!busy) onClose()
  }

  return (
    <Dialog title="Enter a code" onClose={close} describedBy="code-hint">
      <p id="code-hint" className="dialog-text">
        Whoever is in the room can see it at the top of their lobby.
      </p>
      <form onSubmit={submit} noValidate aria-busy={busy}>
        <input
          ref={input}
          className="code-input"
          value={typed}
          onChange={(event) => {
            setEmpty(false)
            onType(event.target.value)
          }}
          readOnly={busy}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          data-autofocus
          aria-label="Code"
          aria-invalid={problem !== null}
          aria-describedby="code-problem"
        />
        <p id="code-problem" className="form-error" role="alert">
          {problem}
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
