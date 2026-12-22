import { useEffect, useRef, useState } from 'react'
import { HowToPlayButton, HowToPlayDialog } from './HowToPlay.tsx'

// The caller marks its screen inert while `open` is true.
export function useHowToPlay(startOpen = false) {
  const [open, setOpen] = useState(startOpen)
  const button = useRef<HTMLButtonElement>(null)
  const wasOpen = useRef(open)
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus()
    wasOpen.current = open
  }, [open])
  return {
    open,
    button: <HowToPlayButton ref={button} onOpen={() => setOpen(true)} />,
    dialog: open ? <HowToPlayDialog onClose={() => setOpen(false)} /> : null,
  }
}
