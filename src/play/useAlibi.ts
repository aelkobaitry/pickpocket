import { useEffect, useRef, useState } from 'react'
import type { PlayerView } from '../game/index.js'
import { useRoom } from '../room/context.ts'
import { alibiErrorText, cancelCards } from './playText.ts'

interface Marked<T> {
  value: T
  at: number
}

export interface AlibiControls {
  // How many cancel cards you could play now; 0 outside a window or once you're out.
  held: number
  sending: boolean
  // False while one is on its way, and after it's accepted until the view shows it.
  ready: boolean
  error: string | null
  play(): void
  // A card pressed in your hand: only a cancel card is played, and only during a window.
  onCard(cardId: string): void
}

export function useAlibi(game: PlayerView): AlibiControls {
  const { api, serverNow } = useRoom()
  const [error, setError] = useState<Marked<string> | null>(null)
  const [sent, setSent] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  // Every Alibi and every play adds to the log, so its length tells one window from the next.
  const at = game.log.length
  const latest = useRef(at)
  useEffect(() => {
    latest.current = at
  }, [at])
  const cards = cancelCards(game)
  const deadline = game.phase.kind === 'window' ? game.phase.deadline : null
  const open = () => deadline !== null && deadline > serverNow()
  const ready = cards.length > 0 && !sending && sent !== at && open()

  // Nothing else re-renders the table at 0:00, so the hand would still take a cancel press.
  const [, setClosed] = useState(0)
  useEffect(() => {
    if (deadline === null) return
    const left = deadline - serverNow()
    if (left <= 0) return
    const id = setTimeout(() => setClosed((n) => n + 1), left + 1)
    return () => clearTimeout(id)
  }, [deadline, serverNow])

  async function send(cardId: string) {
    if (busy.current) return
    busy.current = true
    setSending(true)
    setError(null)
    try {
      await api.action({ type: 'alibi', cardId })
      setSent(at)
    } catch (caught) {
      // Keyed to the view showing when the answer came, so "too late" outlives the closed window.
      setError({ value: alibiErrorText(caught), at: latest.current })
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return {
    held: cards.length,
    sending,
    ready,
    error: error !== null && error.at === at ? error.value : null,
    play() {
      if (ready && open() && !busy.current) void send(cards[0].id)
    },
    onCard(cardId) {
      if (!ready || !open() || busy.current) return
      if (cards.some((card) => card.id === cardId)) void send(cardId)
    },
  }
}
