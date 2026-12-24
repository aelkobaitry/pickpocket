import type { PersonView } from '../live/index.js'

interface RemoveKittyProps {
  kitty: PersonView
  disabled: boolean
  onRemove: (id: string) => void
}

export function RemoveKitty({ kitty, disabled, onRemove }: RemoveKittyProps) {
  return (
    <button
      type="button"
      className="kitty-remove"
      aria-label={`Remove ${kitty.nickname}`}
      disabled={disabled}
      onClick={() => onRemove(kitty.id)}
    >
      <span aria-hidden="true">×</span>
    </button>
  )
}
