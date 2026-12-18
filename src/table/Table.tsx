import type { ReactNode } from 'react'
import type { Card as CardData, PlayerView } from '../game/index.js'
import { Pile } from './Pile.tsx'
import { PlayerHand } from './PlayerHand.tsx'
import { Seat } from './Seat.tsx'
import { TableFrame } from './TableFrame.tsx'
import { plural } from './cardLook.ts'
import { seatTags, seatingFor } from './seating.ts'
import type { SeatInfo, SeatingInput } from './seating.ts'

interface TableProps extends SeatingInput {
  game: PlayerView
  header?: ReactNode
  // Shown under the bottom seat for someone who isn't playing.
  note?: ReactNode
  onPlay?: (cardId: string) => void
}

export function Table({ game, names, hostId, left, header, note, onPlay }: TableProps) {
  const seating = seatingFor(game, { names, hostId, left })
  const top = game.discard.at(-1)
  const bottom =
    seating.you && game.hand ? (
      <YourPlace seat={seating.you} hand={game.hand} onPlay={onPlay} />
    ) : (
      <div className="watch-place">
        {seating.bottom && <Seat {...seating.bottom} />}
        {note}
      </div>
    )
  return (
    <TableFrame
      header={header}
      opponents={seating.opponents.map((seat) => (
        <Seat key={seat.id} {...seat} />
      ))}
      center={
        <>
          <Pile kind="draw" count={game.drawCount} />
          <Pile kind="discard" count={game.discard.length} top={top?.kind} />
        </>
      }
      hand={bottom}
    />
  )
}

function YourPlace({
  seat,
  hand,
  onPlay,
}: {
  seat: SeatInfo
  hand: readonly CardData[]
  onPlay?: (cardId: string) => void
}) {
  const tags = seatTags(seat)
  const shown = tags.filter((tag) => tag !== 'You' && tag !== 'Your turn')
  return (
    <div className="your-place">
      {hand.length > 0 ? (
        <PlayerHand cards={hand} onPlay={onPlay} />
      ) : (
        <p className="hand-empty">{seat.out ? 'You’re out of cards.' : 'No cards in your hand.'}</p>
      )}
      <p
        className="your-seat"
        role="group"
        aria-label={[seat.name, plural(seat.count), ...tags].join(', ')}
        data-turn={seat.turn || undefined}
      >
        <span className="your-name">{seat.name}</span>
        <span aria-hidden="true">{[plural(seat.count), ...shown].join(' · ')}</span>
      </p>
    </div>
  )
}
