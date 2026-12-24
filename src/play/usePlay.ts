import { useRef, useState } from 'react'
import { canDouble, logEnd, needsSecondTarget } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import type { ClientAction } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { canPlay, partnerErrorText, playErrorText, startPlay } from './playText.ts'
import type { PlayStart } from './playText.ts'

interface Marked<T> {
  value: T
  at: number
}

interface Pending {
  cardId: string
  // The Dual Wield already picked, once the card to go with it is being chosen.
  with?: string
  // The first player, once a card that takes two is asking for the second.
  first?: string
}

export interface PlayControls {
  onPlay?: (cardId: string) => void
  prompt: Exclude<PlayStart, { kind: 'send' }> | null
  sending: boolean
  error: string | null
  target(cardId: string, target?: string, withId?: string): void
  cancel(): void
  // Set only while an optional play is yours.
  endTurn?: () => void
}

export function usePlay(game: PlayerView): PlayControls {
  const { api } = useRoom()
  const [pending, setPending] = useState<Marked<Pending> | null>(null)
  const [error, setError] = useState<Marked<string> | null>(null)
  const [sent, setSent] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  // Every play adds to the log, so its length tells one moment of the game from the next.
  const at = logEnd(game)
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

  const open = pending !== null && pending.at === at && canPlay(game)
  const start = open
    ? startPlay(game, pending.value.cardId, pending.value.with, pending.value.first)
    : null

  function begin(cardId: string, withId?: string) {
    if (!ready || busy.current) return
    const next = startPlay(game, cardId, withId)
    if (!next) return
    setError(null)
    if (next.kind === 'send') void send(next.action)
    else setPending({ value: withId === undefined ? { cardId } : { cardId, with: withId }, at })
  }

  // While a Dual Wield waits for its partner, a card pressed in the hand is that partner.
  function choose(cardId: string) {
    if (start?.kind === 'pair') {
      if (cardId === start.cardId) return
      const partner = game.hand?.find((c) => c.id === cardId)
      if (partner && !canDouble(partner.kind)) {
        setError({ value: partnerErrorText(partner.kind), at })
        return
      }
      begin(cardId, start.cardId)
      return
    }
    begin(cardId)
  }
  return {
    onPlay: ready ? choose : undefined,
    prompt: start && start.kind !== 'send' ? start : null,
    sending,
    error: error !== null && error.at === at ? error.value : null,
    target(cardId, target, withId) {
      if (!canPlay(game)) return
      const paired = withId === undefined ? {} : { with: withId }
      const first = start?.kind === 'pick' && start.cardId === cardId ? start.first : undefined
      const kind = game.hand?.find((c) => c.id === cardId)?.kind
      if (first === undefined && target !== undefined && kind && needsSecondTarget(kind)) {
        setPending({ value: { cardId, ...paired, first: target }, at })
        return
      }
      const aim =
        first !== undefined
          ? { target: first, secondTarget: target }
          : target === undefined
            ? {}
            : { target }
      void send({ type: 'play', cardId, ...aim, ...paired })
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
