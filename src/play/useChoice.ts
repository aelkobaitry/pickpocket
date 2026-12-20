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
  // A face-down pick: the places picked in each hand, in the order the view lists the hands.
  spots: number[][]
  sending: boolean
  sent: boolean
  ready: boolean
  error: string | null
  toggle(cardId: string): void
  toggleSpot(pick: number, spot: number): void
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
  const [spots, setSpots] = useState<Marked<number[][]> | null>(null)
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

  const blind = asked?.kind === 'blind' ? asked : undefined
  const ids = new Set(mine?.cards.map((card) => card.id))
  const chosen = picked !== null && picked.at === at ? picked.value.filter((id) => ids.has(id)) : []
  const places = (blind?.picks ?? []).map((pick, i) =>
    spots !== null && spots.at === at
      ? (spots.value[i] ?? []).filter((spot) => spot < pick.size)
      : [],
  )
  const done = sent === at
  const free = (mine !== undefined || blind !== undefined) && !sending && !done && open()
  const ready =
    free &&
    (mine
      ? chosen.length === mine.count
      : blind!.picks.every((pick, i) => places[i].length === pick.count))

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
    spots: places,
    sending,
    sent: done,
    ready,
    error: error !== null && error.at === at ? error.value : null,
    toggle(cardId) {
      if (!free || !mine || busy.current || !ids.has(cardId)) return
      const next = toggled(chosen, cardId, mine.count)
      if (next === null) return
      setPicked({ value: next, at })
      setError(null)
    },
    toggleSpot(pick, spot) {
      const hand = blind?.picks[pick]
      if (!free || !hand || busy.current || spot < 0 || spot >= hand.size) return
      const next = toggled(places[pick], spot, hand.count)
      if (next === null) return
      setSpots({ value: places.map((row, i) => (i === pick ? next : row)), at })
      setError(null)
    },
    confirm() {
      if (!ready || !open() || busy.current || latest.current !== at) return
      void send(blind ? { type: 'choose', spots: places } : { type: 'choose', cardIds: chosen })
    },
    pickRarity(rarity) {
      if (asked?.kind !== 'rarity' || sending || done || !open() || busy.current) return
      if (latest.current === at) void send({ type: 'pickRarity', rarity })
    },
  }
}

// A one-card pick swaps on a press; a bigger one fills up to its count.
function toggled<T>(chosen: readonly T[], item: T, count: number): T[] | null {
  if (chosen.includes(item)) return chosen.filter((x) => x !== item)
  if (count === 1) return [item]
  if (chosen.length < count) return [...chosen, item]
  return null
}
