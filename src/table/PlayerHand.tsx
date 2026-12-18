import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { Hand } from './Hand.tsx'
import {
  NO_FOCUS,
  dropPick,
  focusCard,
  hoverCard,
  pickedCard,
  pressCard,
  shownCard,
} from './handFocus.ts'
import type { HandFocus, PressVia } from './handFocus.ts'

interface PlayerHandProps {
  cards: readonly CardData[]
  onPlay?: (cardId: string) => void
}

function cardIdOf(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null
}

export function PlayerHand({ cards, onPlay }: PlayerHandProps) {
  const [focus, setFocusState] = useState(NO_FOCUS)
  // Events in one gesture (pointerdown, focus, click) each see the state the one before left.
  const current = useRef(NO_FOCUS)
  const lastPointer = useRef<PressVia>('key')
  const root = useRef<HTMLDivElement>(null)
  const ids = cards.map((card) => card.id)
  const shown = shownCard(focus, ids)
  const picked = pickedCard(focus, ids)
  const shownKind = cards.find((card) => card.id === shown)?.kind

  function setFocus(next: (focus: HandFocus) => HandFocus) {
    current.current = next(current.current)
    setFocusState(current.current)
  }

  useEffect(() => {
    if (picked === null) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setFocus(dropPick)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [picked])

  function press(id: string, via: PressVia) {
    const result = pressCard(current.current, id, via)
    setFocus(() => result.focus)
    if (result.play) onPlay?.(id)
  }

  function onPointerOver(event: ReactPointerEvent) {
    if (event.pointerType === 'mouse') setFocus((f) => hoverCard(f, cardIdOf(event.target)))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      setFocus(dropPick)
      return
    }
    const id = cardIdOf(event.target)
    if (id === null || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    if (!event.repeat) press(id, 'key')
  }

  return (
    <div
      className="player-hand"
      ref={root}
      onPointerOver={onPointerOver}
      onPointerLeave={() => setFocus((f) => hoverCard(f, null))}
      onPointerDown={(event) => {
        lastPointer.current = event.pointerType === 'mouse' ? 'mouse' : 'touch'
      }}
      onFocus={(event) => setFocus((f) => focusCard(f, cardIdOf(event.target)))}
      onBlur={() => setFocus((f) => focusCard(f, null))}
      onKeyDown={onKeyDown}
    >
      {shownKind !== undefined && (
        <div className="hand-detail" aria-hidden="true" data-card-kind={shownKind}>
          <Card kind={shownKind} size="large" />
        </div>
      )}
      <Hand>
        {cards.map((card, i) => (
          <Card
            key={card.id}
            cardId={card.id}
            kind={card.kind}
            selected={picked === card.id}
            style={{ '--i': i } as CSSProperties}
            onClick={() => {
              // A click with no pointer behind it comes from a keyboard or a screen reader.
              const via = lastPointer.current
              lastPointer.current = 'key'
              press(card.id, via)
            }}
          />
        ))}
      </Hand>
    </div>
  )
}
