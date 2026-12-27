import { useCallback, useEffect, useRef, useState } from 'react'
import { pageHidden } from '../live/index.js'

export const POLL_ROOMS_MS = 5_000

export interface Polled<T> {
  // The last answer; null until the first.
  answer: T | null
  // It can't be trusted: the first request failed, or two in a row since.
  down: boolean
  // A refresh asked for by a press is on its way.
  refreshing: boolean
  refresh(): void
}

// A room's line or the list, without a live connection: the free plan has only so many. Asks while the
// page is showing. ask keeps its identity between renders; a new one starts over, null asks nothing.
export function usePolled<T extends object | string>(ask: (() => Promise<T>) | null): Polled<T> {
  const [answer, setAnswer] = useState<T | null>(null)
  const [misses, setMisses] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const askNow = useRef(() => {})

  useEffect(() => {
    if (!ask) return
    const send = ask
    let stopped = false
    let loading = false
    let again = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function load(): void {
      clearTimeout(timer)
      if (loading) {
        // The answer on its way may be older than what the caller knows.
        again = true
        return
      }
      loading = true
      send()
        .then((reply) => {
          if (stopped) return
          setAnswer(reply)
          setMisses(0)
        })
        .catch(() => {
          if (!stopped) setMisses((n) => n + 1)
        })
        .finally(() => {
          if (stopped) return
          loading = false
          if (again) {
            again = false
            load()
            return
          }
          setRefreshing(false)
          if (!pageHidden()) timer = setTimeout(load, POLL_ROOMS_MS)
        })
    }

    function onVisibility(): void {
      if (pageHidden()) clearTimeout(timer)
      else load()
    }

    askNow.current = load
    document.addEventListener('visibilitychange', onVisibility)
    if (!pageHidden()) load()
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      setAnswer(null)
      setMisses(0)
      setRefreshing(false)
    }
  }, [ask])

  const refresh = useCallback(() => {
    setRefreshing(true)
    askNow.current()
  }, [])

  // The state above is cleared a moment after ask goes.
  if (!ask) return { answer: null, down: false, refreshing: false, refresh }
  return { answer, down: misses > (answer === null ? 0 : 1), refreshing, refresh }
}
