import { useEffect, useState } from 'react'

// Renders once more just after the deadline, by the given clock, so a control can close at 0:00.
export function useRenderAt(deadline: number | null, now: () => number): void {
  const [, setPassed] = useState(0)
  useEffect(() => {
    if (deadline === null) return
    const left = deadline - now()
    if (left <= 0) return
    const id = setTimeout(() => setPassed((n) => n + 1), left + 1)
    return () => clearTimeout(id)
  }, [deadline, now])
}
