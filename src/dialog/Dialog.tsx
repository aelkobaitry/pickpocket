import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

interface DialogProps {
  title: string
  // Escape, or a press on what is behind the dialog.
  onClose: () => void
  // The id of the words inside that say what it is about.
  describedBy?: string
  children: ReactNode
}

// Mount it to open it. The caller marks the screen behind it inert, and an element inside with
// data-autofocus takes the focus.
export function Dialog({ title, onClose, describedBy, children }: DialogProps) {
  const heading = useId()
  const panel = useRef<HTMLElement>(null)
  const pressedOutside = useRef(false)
  // Read before the screen behind turns inert, which takes the focus away from it.
  const [opener] = useState(() => document.activeElement)
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current
    first?.focus()
    return () => {
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [opener])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div
      className="dialog-back"
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // A press that starts in the dialog and ends outside it, like selecting text, keeps it open.
        if (event.target === event.currentTarget && pressedOutside.current) onClose()
      }}
    >
      <section
        ref={panel}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={heading}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        <h2 id={heading}>{title}</h2>
        {children}
      </section>
    </div>
  )
}
