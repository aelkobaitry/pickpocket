import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { CardFan } from './CardFan.tsx'
import { cardLook, plural } from './cardLook.ts'
import { frontCount, seatTags } from './seating.ts'
import type { SeatMarks } from './seating.ts'

interface SeatProps extends Partial<SeatMarks> {
  id?: string
  name: string
  count: number
  inFront?: readonly CardData[]
  // Cards on their way to this seat, not yet in its fan.
  held?: number
  // Cards in front still on their way there, by id.
  arriving?: readonly string[]
}

export function Seat({ id, name, count, inFront = [], held = 0, arriving, ...marks }: SeatProps) {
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
      data-front={inFront.length > 0 || undefined}
      style={frontCount(inFront)}
    >
      <div className="seat-cards">
        <CardFan count={count} held={held} />
        <InFront cards={inFront} arriving={arriving} />
      </div>
      <span className="seat-name">{name}</span>
      {shown.length > 0 && (
        <span className="seat-tags" aria-hidden="true" title={shown.join(' · ')}>
          {shown.join(' · ')}
        </span>
      )}
    </div>
  )
}

// The seat's label already names the shield, so this only shows the card. A view from a server
// older than this bundle has no cards in front.
export function InFront({
  cards = [],
  arriving = [],
}: {
  cards?: readonly CardData[]
  arriving?: readonly string[]
}) {
  if (cards.length === 0) return null
  return (
    <div className="seat-front" aria-hidden="true">
      {cards.map((card) => (
        <Card
          key={card.id}
          kind={card.kind}
          art={card.art}
          size="small"
          className={
            arriving.includes(card.id) ? 'seat-front-card card-arriving' : 'seat-front-card'
          }
          title={cardLook(card.kind).name}
        />
      ))}
    </div>
  )
}
