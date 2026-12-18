import { useState } from 'react'
import { ApiError } from '../live/index.js'
import { leaveErrorText } from '../join/joinText.ts'
import { useRoom } from '../room/context.ts'

export function useLeave() {
  const { api } = useRoom()
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function leave() {
    setLeaving(true)
    setError(null)
    try {
      await api.leave()
    } catch (caught) {
      // A 401 means the server had already forgotten this browser; its token is cleared.
      if (!(caught instanceof ApiError && caught.status === 401)) setError(leaveErrorText(caught))
      setLeaving(false)
    }
  }

  return { leaving, error, leave }
}
