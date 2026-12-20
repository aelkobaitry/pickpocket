import { useRef, useState } from 'react'
import type { Card, PlayerView } from '../game/index.js'
import { useRoom } from '../room/context.ts'
import { reconcileOrder, sameOrder } from '../table/handOrder.ts'

export interface ArrangeControls {
  // Your hand as you arranged it, ahead of the server; null for someone watching.
  hand: Card[] | null
  arrange(order: string[]): void
}

export function useArrange(game: PlayerView): ArrangeControls {
  const { api } = useRoom()
  const [local, setLocal] = useState<string[] | null>(null)
  const [sending, setSending] = useState(false)
  // Only the newest order goes out, one at a time, so an older one can never land last.
  const queued = useRef<string[] | null>(null)
  const busy = useRef(false)
  const server = game.hand
  const serverIds = server?.map((card) => card.id) ?? []
  const serverKey = serverIds.join('\n')
  const shown = local ? reconcileOrder(local, serverIds) : serverIds
  const shownKey = shown.join('\n')

  // Once the server shows your order, its views lead again.
  if (local !== null && !sending && shownKey === serverKey) setLocal(null)

  async function flush() {
    if (busy.current) return
    busy.current = true
    setSending(true)
    while (queued.current) {
      const order = queued.current
      queued.current = null
      try {
        await api.action({ type: 'arrange', order })
      } catch {
        // Refused (the game ended or you're out) or unsent: the server's order stands.
        if (!queued.current) setLocal(null)
      }
    }
    busy.current = false
    setSending(false)
  }

  let hand: Card[] | null = null
  if (server) {
    const byId = new Map(server.map((card) => [card.id, card]))
    hand = sameOrder(shown, serverIds) ? server : shown.map((id) => byId.get(id)!)
  }

  return {
    hand,
    arrange(order) {
      if (!server || sameOrder(order, shown)) return
      setLocal(order)
      queued.current = order
      void flush()
    },
  }
}
