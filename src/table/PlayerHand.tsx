import { useEffect, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { Hand } from './Hand.tsx'
import {
  NO_FOCUS,
  dropPick,
  focusCard,
  hoverCard,
  keepCards,
  pickedCard,
  pressCard,
  shownCard,
} from './handFocus.ts'
import type { HandFocus, PressVia } from './handFocus.ts'

interface PlayerHandProps {
  cards: readonly CardData[]
  onPlay?: (cardId: string) => void
  // Cards that can answer the open window now; they lift out of the fan and glow.
  ready?: readonly string[]
}

// A double-click or a quick extra tap must not play the same card twice.
const REPLAY_MS = 300

function cardIdOf(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null
}

export function PlayerHand({ cards, onPlay, ready = [] }: PlayerHandProps) {
  const [focus, setFocusState] = useState(NO_FOCUS)
  // Events in one gesture (pointerdown, focus, click) each see the state the one before left.
  const current = useRef(NO_FOCUS)
  // The last input anywhere on the page: focus from a click shouldn't enlarge a card.
  const lastInput = useRef<PressVia>('key')
  const lastPlay = useRef<{ id: string; at: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const ids = cards.map((card) => card.id)
  const idsKey = ids.join('\n')
  const shown = shownCard(focus, ids)
  const picked = pickedCard(focus, ids)
  const enlarged = cards.find((card) => card.id === shown)

  function setFocus(next: (focus: HandFocus) => HandFocus) {
    current.current = next(current.current)
    setFocusState(current.current)
  }

  useEffect(() => {
    const onKey = () => {
      lastInput.current = 'key'
    }
    const onPointer = (event: PointerEvent) => {
      lastInput.current = event.pointerType === 'mouse' ? 'mouse' : 'touch'
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointer, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])

  useEffect(() => {
    const ids = idsKey.split('\n')
    setFocus((f) => keepCards(f, ids))
  }, [idsKey])

  useEffect(() => {
    if (picked === null) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setFocus(dropPick)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [picked])

  function onCardClick(id: string, event: ReactMouseEvent) {
    // A click with no pointer behind it (detail 0) comes from a keyboard or a screen reader.
    let via: PressVia = 'key'
    if (event.detail !== 0) via = lastInput.current === 'mouse' ? 'mouse' : 'touch'
    const result = pressCard(current.current, id, via)
    setFocus(() => result.focus)
    if (!result.play) return
    const last = lastPlay.current
    if (last?.id === id && event.timeStamp - last.at < REPLAY_MS) return
    lastPlay.current = { id, at: event.timeStamp }
    if (!onPlay) return
    // The enlarged card would cover whatever the play opens, such as a target picker.
    setFocus(dropPick)
    onPlay(id)
  }

  function onPointerOver(event: ReactPointerEvent) {
    if (event.pointerType === 'mouse') setFocus((f) => hoverCard(f, cardIdOf(event.target)))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') setFocus(dropPick)
    // Holding Enter would repeat the click: pick, then play.
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
  }

  return (
    <div
      className="player-hand"
      ref={root}
      onPointerOver={onPointerOver}
      onPointerLeave={() => setFocus((f) => hoverCard(f, null))}
      onFocus={(event) => {
        if (lastInput.current === 'key') setFocus((f) => focusCard(f, cardIdOf(event.target)))
      }}
      onBlur={() => setFocus((f) => focusCard(f, null))}
      onKeyDown={onKeyDown}
    >
      {enlarged && (
        <div className="hand-detail" aria-hidden="true" data-card-kind={enlarged.kind}>
          <Card kind={enlarged.kind} art={enlarged.art} size="large" named />
        </div>
      )}
      <Hand>
        {cards.map((card, i) => (
          <Card
            key={card.id}
            cardId={card.id}
            kind={card.kind}
            art={card.art}
            selected={picked === card.id}
            ready={ready.includes(card.id)}
            style={{ '--i': i } as CSSProperties}
            onClick={(event) => onCardClick(card.id, event)}
          />
        ))}
      </Hand>
    </div>
  )
}
