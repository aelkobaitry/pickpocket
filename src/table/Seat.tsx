import type { Card as CardData } from '../game/index.js'
import { TARGET_ASK_ID } from '../play/targetText.ts'
import { CatIcon } from '../room/CatIcon.tsx'
import { Card } from './Card.tsx'
import { CardFan } from './CardFan.tsx'
import { cardLook, plural } from './cardLook.ts'
import { ShieldBadge, TurnCoin } from './SeatBadges.tsx'
import { KITTY_TAG, frontCount, seatTags, shieldTag } from './seating.ts'
import type { SeatMarks } from './seating.ts'
import type { Targets } from './Table.tsx'

interface SeatProps extends Partial<SeatMarks> {
  id?: string
  name: string
  count: number
  inFront?: readonly CardData[]
  // Cards on their way to this seat, not yet in its fan.
  held?: number
  // Cards in front still on their way there, by id.
  arriving?: readonly string[]
  targets?: Targets
  // The card in play is aimed at this seat.
  hit?: boolean
  won?: boolean
}

export function Seat({
  id,
  name,
  count,
  inFront = [],
  held = 0,
  arriving,
  targets,
  hit = false,
  won = false,
  ...marks
}: SeatProps) {
  const tags = seatTags(marks)
  const hidden = ['Their turn', 'Your turn', KITTY_TAG, shieldTag()]
  const shown = tags.filter((tag) => !hidden.includes(tag))
  const aim = id !== undefined && targets?.ids.includes(id) ? { id, targets } : null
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
      data-kitty={marks.kitty || undefined}
      data-front={inFront.length > 0 || undefined}
      data-hit={hit || undefined}
      data-won={won || undefined}
      data-aim={targets ? (aim ? 'yes' : 'no') : undefined}
      style={frontCount(inFront)}
    >
      <div className="seat-cards">
        <CardFan count={count} held={held} />
        <InFront cards={inFront} arriving={arriving} />
      </div>
      <span className="seat-label">
        <span className="seat-name">
          {marks.kitty && <CatIcon />}
          {name}
        </span>
        <TurnCoin seat={id} on={!!marks.turn} />
      </span>
      {(marks.shielded || shown.length > 0) && (
        <span className="seat-marks">
          {marks.shielded && <ShieldBadge />}
          {shown.length > 0 && (
            <span className="seat-tags" aria-hidden="true" title={shown.join(' · ')}>
              {shown.join(' · ')}
            </span>
          )}
        </span>
      )}
      {aim && (
        <button
          type="button"
          className="seat-target"
          data-target-id={aim.id}
          aria-label={[name, plural(count), ...(marks.kitty ? [KITTY_TAG] : [])].join(', ')}
          aria-describedby={TARGET_ASK_ID}
          disabled={aim.targets.busy}
          onClick={() => aim.targets.pick(aim.id)}
        />
      )}
    </div>
  )
}

// The seat's label already names the shield, so this only shows the card. A view from a server
// older than this bundle has no cards in front. Phones leave these out (table.css): too small to read.
export function InFront({
  cards = [],
  arriving = [],
  mine = false,
}: {
  cards?: readonly CardData[]
  arriving?: readonly string[]
  // Yours, beside your hand, as big as the cards in your hand.
  mine?: boolean
}) {
  if (cards.length === 0) return null
  return (
    <div className="seat-front" aria-hidden="true">
      {cards.map((card) => (
        <Card
          key={card.id}
          kind={card.kind}
          art={card.art}
          size={mine ? 'normal' : 'small'}
          className={
            arriving.includes(card.id) ? 'seat-front-card card-arriving' : 'seat-front-card'
          }
          title={cardLook(card.kind).name}
        />
      ))}
    </div>
  )
}
