import { useEffect, useRef, useState } from 'react'
import { logEnd } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import { useRoom } from '../room/context.ts'
import {
  alibiErrorText,
  answerCardIds,
  cancelCards,
  counterCards,
  counterErrorText,
} from './playText.ts'
import { useRenderAt } from './useRenderAt.ts'

interface Marked<T> {
  value: T
  at: number
}

export interface AlibiControls {
  // How many cancel cards you could play now; 0 outside a window or once you're out.
  held: number
  // How many Counterattacks you could play now: 0 unless the card as it stands hits you.
  counters: number
  sending: boolean
  // False while one is on its way, and after it's accepted until the view shows it.
  ready: boolean
  // The hand cards that could answer right now: none unless ready.
  answers: string[]
  error: string | null
  play(): void
  counter(): void
  // A card pressed in your hand: only a cancel card, or a Counterattack you can play, is played.
  onCard(cardId: string): void
}

export function useAlibi(game: PlayerView): AlibiControls {
  const { api, serverNow } = useRoom()
  const [error, setError] = useState<Marked<string> | null>(null)
  const [sent, setSent] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  // Every cancel and every play adds to the log, so its length tells one window from the next.
  const at = logEnd(game)
  const latest = useRef(at)
  useEffect(() => {
    latest.current = at
  }, [at])
  const cards = cancelCards(game)
  const counters = counterCards(game)
  const deadline = game.phase.kind === 'window' ? game.phase.deadline : null
  const open = () => deadline !== null && deadline > serverNow()
  const ready = cards.length + counters.length > 0 && !sending && sent !== at && open()

  // Nothing else re-renders the table at 0:00, so the hand would still take a cancel press.
  useRenderAt(deadline, serverNow)

  async function send(cardId: string, type: 'alibi' | 'counter') {
    if (busy.current) return
    busy.current = true
    setSending(true)
    setError(null)
    try {
      await api.action({ type, cardId })
      setSent(at)
    } catch (caught) {
      const text = type === 'alibi' ? alibiErrorText(caught) : counterErrorText(caught)
      // Keyed to the view showing when the answer came, so "too late" outlives the closed window.
      setError({ value: text, at: latest.current })
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return {
    held: cards.length,
    counters: counters.length,
    sending,
    ready,
    answers: ready ? answerCardIds(game) : [],
    error: error !== null && error.at === at ? error.value : null,
    play() {
      if (ready && cards.length > 0 && open() && !busy.current) void send(cards[0].id, 'alibi')
    },
    counter() {
      if (ready && counters.length > 0 && open() && !busy.current) {
        void send(counters[0].id, 'counter')
      }
    },
    onCard(cardId) {
      if (!ready || !open() || busy.current) return
      if (cards.some((card) => card.id === cardId)) void send(cardId, 'alibi')
      else if (counters.some((card) => card.id === cardId)) void send(cardId, 'counter')
    },
  }
}
