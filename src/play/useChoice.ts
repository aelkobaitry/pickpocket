import { useEffect, useRef, useState } from 'react'
import type { PlayerView, Rarity } from '../game/index.js'
import type { ClientAction } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { choiceErrorText } from './playText.ts'
import { useRenderAt } from './useRenderAt.ts'

interface Marked<T> {
  value: T
  at: string
}

export interface ChoiceControls {
  picked: string[]
  sending: boolean
  sent: boolean
  ready: boolean
  error: string | null
  toggle(cardId: string): void
  confirm(): void
  // For a rarity pick, which is sent on the press.
  pickRarity(rarity: Rarity): void
}

// A pick adds nothing to the log, so the deadline tells one choice from the next as well.
export function keyOf(game: PlayerView): string {
  const deadline = game.phase.kind === 'choice' ? game.phase.deadline : ''
  return `${game.log.length}:${deadline}`
}

export function useChoice(game: PlayerView): ChoiceControls {
  const { api, serverNow } = useRoom()
  const [picked, setPicked] = useState<Marked<string[]> | null>(null)
  const [error, setError] = useState<Marked<string> | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const busy = useRef(false)
  const at = keyOf(game)
  const latest = useRef(at)
  useEffect(() => {
    latest.current = at
  }, [at])

  const asked = game.phase.kind === 'choice' ? game.phase.mine : undefined
  const mine = asked?.kind === 'cards' ? asked : undefined
  const deadline = asked && game.phase.kind === 'choice' ? game.phase.deadline : null
  const open = () => deadline !== null && deadline > serverNow()
  useRenderAt(deadline, serverNow)

  const ids = new Set(mine?.cards.map((card) => card.id))
  const chosen = picked !== null && picked.at === at ? picked.value.filter((id) => ids.has(id)) : []
  const done = sent === at
  const free = mine !== undefined && !sending && !done && open()
  const ready = free && chosen.length === mine.count

  async function send(action: ClientAction) {
    if (busy.current) return
    busy.current = true
    setSending(true)
    setError(null)
    try {
      await api.action(action)
      setSent(at)
    } catch (caught) {
      // Keyed to the view showing when the answer came, so "too late" outlives the closed choice.
      setError({ value: choiceErrorText(caught), at: latest.current })
    } finally {
      busy.current = false
      setSending(false)
    }
  }

  return {
    picked: chosen,
    sending,
    sent: done,
    ready,
    error: error !== null && error.at === at ? error.value : null,
    toggle(cardId) {
      if (!free || busy.current || !ids.has(cardId)) return
      let next: string[]
      if (chosen.includes(cardId)) next = chosen.filter((id) => id !== cardId)
      else if (mine.count === 1) next = [cardId]
      else if (chosen.length < mine.count) next = [...chosen, cardId]
      else return
      setPicked({ value: next, at })
      setError(null)
    },
    confirm() {
      if (ready && open() && !busy.current && latest.current === at) {
        void send({ type: 'choose', cardIds: chosen })
      }
    },
    pickRarity(rarity) {
      if (asked?.kind !== 'rarity' || sending || done || !open() || busy.current) return
      if (latest.current === at) void send({ type: 'pickRarity', rarity })
    },
  }
}
