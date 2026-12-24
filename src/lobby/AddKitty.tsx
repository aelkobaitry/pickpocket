import type { RefObject } from 'react'

interface AddKittyProps {
  ref: RefObject<HTMLButtonElement | null>
  off: boolean
  onAdd: () => void
}

// aria-disabled, not disabled: a disabled button drops focus, and each press turns this one off.
export function AddKitty({ ref, off, onAdd }: AddKittyProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="button lobby-add"
      aria-disabled={off || undefined}
      onClick={() => {
        if (!off) onAdd()
      }}
    >
      Add kitty
    </button>
  )
}
