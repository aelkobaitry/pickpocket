import { useCallback } from 'react'
import type { RoomSummary, RoomsReply } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { isError } from './joinText.ts'
import { usePolled } from './usePolled.ts'
import type { Polled } from './usePolled.ts'

// Anything else, such as a page from a server without the list, counts as no answer.
function checked<T>(fits: boolean, reply: T): T {
  if (!fits) throw new TypeError('not what was asked for')
  return reply
}

export function useRoomList(): Polled<RoomsReply> {
  const { api } = useRoom()
  return usePolled(
    useCallback(
      () => api.rooms().then((reply) => checked(Array.isArray(reply?.rooms), reply)),
      [api],
    ),
  )
}

// The room a code names, or 'closed' when no open room has it. Asks nothing without a code.
export function useRoomByCode(code: string | null): Polled<RoomSummary | 'closed'> {
  const { api } = useRoom()
  const ask = useCallback(async (): Promise<RoomSummary | 'closed'> => {
    try {
      const reply = await api.room(code!)
      return checked(typeof reply?.name === 'string', reply)
    } catch (error) {
      if (isError(error, 'room-not-open')) return 'closed'
      throw error
    }
  }, [api, code])
  return usePolled(code === null ? null : ask)
}
