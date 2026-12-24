import { useState } from 'react'
import { ApiError } from '../live/index.js'
import type { VersionReply } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { kittyErrorText } from './lobbyText.ts'

export interface KittyControls {
  pending: boolean
  error: string | null
  add(): Promise<void>
  remove(id: string): Promise<void>
  clearError(): void
}

export function useKitties(version: number): KittyControls {
  const { api } = useRoom()
  const [sending, setSending] = useState(false)
  // The buttons wait for the view that shows the change, so a quick second tap counts the new seat.
  const [changedAt, setChangedAt] = useState(0)
  const [error, setError] = useState<string | null>(null)

  async function send(change: () => Promise<VersionReply>) {
    setSending(true)
    setError(null)
    try {
      setChangedAt((await change()).version)
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) setError(kittyErrorText(caught))
    }
    setSending(false)
  }

  return {
    pending: sending || version < changedAt,
    error,
    add: () => send(api.addKitty),
    remove: (id) => send(() => api.removeKitty(id)),
    clearError: () => setError(null),
  }
}
