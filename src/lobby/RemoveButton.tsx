import type { PersonView } from '../live/index.js'

interface RemoveButtonProps {
  person: PersonView
  disabled: boolean
  onRemove: (person: PersonView) => void
}

// On a kitty's seat, which empties at once, and on a player's, which asks first.
export function RemoveButton({ person, disabled, onRemove }: RemoveButtonProps) {
  return (
    <button
      type="button"
      className="seat-remove"
      aria-label={`Remove ${person.nickname}`}
      aria-haspopup={person.kitty ? undefined : 'dialog'}
      disabled={disabled}
      onClick={() => onRemove(person)}
    >
      <span aria-hidden="true">×</span>
    </button>
  )
}
