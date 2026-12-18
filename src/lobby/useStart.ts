import { useState } from 'react'
import { ApiError } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { startErrorText } from './lobbyText.ts'

export interface StartControls {
  pending: boolean
  error: string | null
  start(): Promise<void>
  clearError(): void
}

export function useStart(version: number): StartControls {
  const { api } = useRoom()
  const [starting, setStarting] = useState(false)
  // The version a successful start returned: Start stays pressed until a view at least that new arrives.
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pending = starting || (startedAt !== null && version < startedAt)

  async function start() {
    setStarting(true)
    setError(null)
    try {
      const reply = await api.start()
      setStartedAt(reply.version)
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) setError(startErrorText(caught))
    }
    setStarting(false)
  }

  return { pending, error, start, clearError: () => setError(null) }
}
