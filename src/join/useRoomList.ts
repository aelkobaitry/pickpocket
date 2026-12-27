import { useCallback, useEffect, useRef, useState } from 'react'
import { pageHidden } from '../live/index.js'
import type { RoomSummary } from '../live/index.js'
import { useRoom } from '../room/context.ts'

export const LIST_POLL_MS = 5_000

export interface RoomList {
  // Null until the first answer.
  rooms: RoomSummary[] | null
  // As many rooms are open as there can be.
  full: boolean
  // The list can't be trusted: the first request failed, or two in a row since.
  down: boolean
  // A refresh asked for by a press is on its way.
  refreshing: boolean
  refresh(): void
  // A refused create knows the rooms are full before the next answer does.
  noteFull(): void
}

// Polls only while the page is showing. The list opens no live connection, since how many rooms there
// can be rests on how many of those the free plan gives.
export function useRoomList(): RoomList {
  const { api } = useRoom()
  const [state, setState] = useState<{ rooms: RoomSummary[] | null; full: boolean }>({
    rooms: null,
    full: false,
  })
  const [misses, setMisses] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const loadNow = useRef(() => {})

  useEffect(() => {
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
      api
        .rooms()
        .then((reply) => {
          // Such as a page in place of an answer, from a server without the list.
          if (!Array.isArray(reply?.rooms)) throw new TypeError('not a room list')
          if (stopped) return
          setState(reply)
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
          if (!pageHidden()) timer = setTimeout(load, LIST_POLL_MS)
        })
    }

    function onVisibility(): void {
      if (pageHidden()) clearTimeout(timer)
      else load()
    }

    loadNow.current = load
    document.addEventListener('visibilitychange', onVisibility)
    if (!pageHidden()) load()
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [api])

  return {
    ...state,
    down: misses > (state.rooms ? 1 : 0),
    refreshing,
    refresh: useCallback(() => {
      setRefreshing(true)
      loadNow.current()
    }, []),
    noteFull: useCallback(() => setState((was) => ({ ...was, full: true })), []),
  }
}
