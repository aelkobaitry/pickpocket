import { useRef, useState } from 'react'
import type { PlayerView } from '../game/index.js'
import type { ClientAction } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { canPlay, playErrorText, startPlay } from './playText.ts'
import type { PlayStart } from './playText.ts'

interface Marked<T> {
  value: T
  at: number
}

export interface PlayControls {
  onPlay?: (cardId: string) => void
  prompt: Exclude<PlayStart, { kind: 'send' }> | null
  sending: boolean
  error: string | null
  target(cardId: string, target?: string): void
  cancel(): void
  // Set only while an optional play is yours.
  endTurn?: () => void
}

export function usePlay(game: PlayerView): PlayControls {
  const { api } = useRoom()
  const [pending, setPending] = useState<Marked<string> | null>(null)
  const [error, setError] = useState<Marked<string> | null>(null)
  const [sent, setSent] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  // Every play adds to the log, so its length tells one moment of the game from the next.
  const at = game.log.length
  // After a play is accepted the old view still shows the card until the new one arrives.
  const ready = canPlay(game) && !sending && sent !== at

  async function send(action: ClientAction) {
    if (busy.current) return
    busy.current = true
    setSending(true)
    setError(null)
    try {
      await api.action(action)
      setPending(null)
      setSent(at)
    } catch (caught) {
      setError({ value: playErrorText(caught), at })
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  function choose(cardId: string) {
    if (!ready || busy.current) return
    const start = startPlay(game, cardId)
    if (!start) return
    setError(null)
    if (start.kind === 'send') void send(start.action)
    else setPending({ value: cardId, at })
  }

  const open = pending !== null && pending.at === at && canPlay(game)
  const start = open ? startPlay(game, pending.value) : null
  return {
    onPlay: ready ? choose : undefined,
    prompt: start && start.kind !== 'send' ? start : null,
    sending,
    error: error !== null && error.at === at ? error.value : null,
    target(cardId, target) {
      if (!canPlay(game)) return
      void send(target === undefined ? { type: 'play', cardId } : { type: 'play', cardId, target })
    },
    cancel() {
      setPending(null)
      setError(null)
    },
    ...(ready && game.phase.kind === 'play' && game.phase.optional
      ? {
          endTurn() {
            setPending(null)
            void send({ type: 'endTurn' })
          },
        }
      : {}),
  }
}
