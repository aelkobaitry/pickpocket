import { useState } from 'react'
import type { ReactNode } from 'react'
import type { Card as CardData } from '../game/index.js'
import { Card } from '../table/index.ts'

// Cards to pick from are too small to read, so the one pointed at, or the last one tapped, also
// shows large above them, like a card in your hand.
export function ReadableCards({
  cards,
  picked,
  children,
}: {
  cards: readonly CardData[]
  picked: readonly string[]
  children: ReactNode
}) {
  const [pointed, setPointed] = useState<string | null>(null)
  const [touch, setTouch] = useState(false)
  const id = pointed ?? (touch ? picked.at(-1) : undefined)
  const card = cards.find((c) => c.id === id)
  return (
    <div
      className="choice-tray"
      onPointerDown={(event) => setTouch(event.pointerType !== 'mouse')}
      onPointerOver={(event) => {
        if (event.pointerType !== 'mouse' || !(event.target instanceof Element)) return
        setPointed(event.target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null)
      }}
      onPointerLeave={() => setPointed(null)}
    >
      {card && (
        <div className="choice-detail" aria-hidden="true">
          <Card kind={card.kind} art={card.art} size="large" />
        </div>
      )}
      {children}
    </div>
  )
}
