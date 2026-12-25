import { useState } from 'react'
import { ApiError } from '../live/index.js'

export interface RoomPress {
  pending: boolean
  error: string | null
  press(): Promise<void>
  clearError(): void
}

// A press that changes the room for everyone, such as Start.
export function useRoomPress(
  version: number,
  send: () => Promise<{ version: number }>,
  errorText: (error: unknown) => string,
): RoomPress {
  const [sending, setSending] = useState(false)
  // The version the answer gave: the button stays pressed until a view at least that new arrives.
  const [doneAt, setDoneAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pending = sending || (doneAt !== null && version < doneAt)

  async function press() {
    setSending(true)
    setError(null)
    try {
      const reply = await send()
      setDoneAt(reply.version)
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) setError(errorText(caught))
    }
    setSending(false)
  }

  return { pending, error, press, clearError: () => setError(null) }
}
