import { useState } from 'react'
import { ApiError } from '../live/index.js'
import type { VersionReply } from '../live/index.js'

export interface HostChange {
  pending: boolean
  error: string | null
  send(change: () => Promise<VersionReply>): Promise<void>
  clearError(): void
}

// Something the host does to the lobby. It stays pending until the view that shows it, so a quick second
// press never acts on the lobby from before.
export function useHostChange(version: number, errorText: (error: unknown) => string): HostChange {
  const [sending, setSending] = useState(false)
  const [changedAt, setChangedAt] = useState(0)
  const [error, setError] = useState<string | null>(null)

  async function send(change: () => Promise<VersionReply>) {
    setSending(true)
    setError(null)
    try {
      setChangedAt((await change()).version)
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) setError(errorText(caught))
    }
    setSending(false)
  }

  return { pending: sending || version < changedAt, error, send, clearError: () => setError(null) }
}
