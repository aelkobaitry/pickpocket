import { Dialog } from '../dialog/Dialog.tsx'
import { removeText } from './lobbyText.ts'

interface RemoveQuestionProps {
  nickname: string
  // Someone is in line for the seat.
  nextInLine: boolean
  onKeep: () => void
  onRemove: () => void
}

export function RemoveQuestion({ nickname, nextInLine, onKeep, onRemove }: RemoveQuestionProps) {
  return (
    <Dialog title={`Remove ${nickname}?`} onClose={onKeep} describedBy="remove-text">
      <p id="remove-text" className="dialog-text">
        {removeText(nickname, nextInLine)}
      </p>
      <div className="dialog-actions">
        <button type="button" className="button" data-autofocus onClick={onKeep}>
          Keep {nickname}
        </button>
        <button type="button" className="button button-primary" onClick={onRemove}>
          Remove {nickname}
        </button>
      </div>
    </Dialog>
  )
}
