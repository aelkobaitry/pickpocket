import type { Card } from '../game/index.js'
import { CardFan } from './CardFan.tsx'
import { cardLook, plural } from './cardLook.ts'
import { seatTags } from './seating.ts'
import type { SeatMarks } from './seating.ts'

interface SeatProps extends Partial<SeatMarks> {
  id?: string
  name: string
  count: number
  inFront?: readonly Card[]
}

export function Seat({ id, name, count, inFront, ...marks }: SeatProps) {
  const tags = seatTags(marks)
  const shown = tags.filter((tag) => tag !== 'Their turn' && tag !== 'Your turn')
  return (
    <div
      className="seat"
      role="group"
      aria-label={[name, plural(count), ...tags].join(', ')}
      data-seat-id={id}
      data-turn={marks.turn || undefined}
      data-away={marks.away || marks.left || undefined}
      data-out={marks.out || undefined}
      data-shielded={marks.shielded || undefined}
      data-skip={marks.skipNext || undefined}
      data-no-draw={marks.noDraw || undefined}
      data-extra-turns={marks.extraTurns || undefined}
      data-you={marks.you || undefined}
    >
      <CardFan count={count} />
      <span className="seat-name">{name}</span>
      {shown.length > 0 && (
        <span className="seat-tags" aria-hidden="true" title={shown.join(' · ')}>
          {shown.join(' · ')}
        </span>
      )}
      <InFront cards={inFront} />
    </div>
  )
}

// The seat's label already names the shield, so this only shows the card. A view from a server
// older than this bundle has no cards in front.
export function InFront({ cards = [] }: { cards?: readonly Card[] }) {
  if (cards.length === 0) return null
  return (
    <span className="seat-front" aria-hidden="true">
      {cards.map((card) => {
        const look = cardLook(card.kind)
        return (
          <span
            key={card.id}
            className="seat-front-card"
            data-kind={card.kind}
            data-effect={look.effect}
            title={look.name}
          >
            {look.glyph}
          </span>
        )
      })}
    </span>
  )
}
