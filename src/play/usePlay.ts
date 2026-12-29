import { useEffect, useMemo, useRef, useState } from 'react'
import { canDouble, logEnd, needsSecondTarget } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import type { ClientAction } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { withEarlyPlay } from './earlyPlay.ts'
import type { PlayRequest } from './earlyPlay.ts'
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

interface Playing extends PlayControls {
  // The game with the card you have just played already gone from your hand. A refused play puts it
  // back; the server's next view replaces it.
  shown: PlayerView
}

export function usePlay(game: PlayerView): Playing {
  const { api } = useRoom()
  const [pending, setPending] = useState<Marked<Pending> | null>(null)
  const [error, setError] = useState<Marked<string> | null>(null)
  const [sent, setSent] = useState<number | null>(null)
  const [early, setEarly] = useState<Marked<PlayRequest> | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  // Every play adds to the log, so its length tells one moment of the game from the next.
  const at = logEnd(game)
  const latest = useRef(at)
  useEffect(() => {
    latest.current = at
  }, [at])
  // After a play is accepted the old view still shows the card until the new one arrives.
  const ready = canPlay(game) && !sending && sent !== at
  const playing = early !== null && early.at === at ? early.value : null
  const shown = useMemo(() => (playing ? withEarlyPlay(game, playing) : game), [game, playing])

  async function send(action: ClientAction) {
    if (busy.current) return
    busy.current = true
    setSending(true)
    setError(null)
    if (action.type === 'play') setEarly({ value: action, at })
    try {
      await api.action(action)
      setPending(null)
      setSent(at)
    } catch (caught) {
      setEarly(null)
      // Keyed to the view showing when the answer came: the table may have moved on, by timeout say.
      setError({ value: playErrorText(caught), at: latest.current })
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
    shown,
    onPlay: ready ? choose : undefined,
    prompt: !playing && start && start.kind !== 'send' ? start : null,
    sending: sending || playing !== null,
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
