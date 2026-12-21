import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Card as CardData, PlayerView } from '../game/index.js'
import { DiscardViewer } from './DiscardViewer.tsx'
import { Pile } from './Pile.tsx'
import { PlayerHand } from './PlayerHand.tsx'
import { InFront, Seat } from './Seat.tsx'
import { TableFrame } from './TableFrame.tsx'
import { plural } from './cardLook.ts'
import { frontCount, seatTags } from './seating.ts'
import type { SeatInfo, Seating } from './seating.ts'

interface TableProps {
  game: PlayerView
  seating: Seating
  header?: ReactNode
  // Shown under the bottom seat for someone who isn't playing.
  note?: ReactNode
  status?: ReactNode
  onPlay?: (cardId: string) => void
  // Hand cards that can answer the open window now.
  ready?: readonly string[]
  // Your hand in the order you set, when it is ahead of the game view.
  hand?: readonly CardData[] | null
  onArrange?: (order: string[]) => void
  // Opens with the discard pile's cards on show, for the previews.
  showDiscard?: boolean
}

export function Table({
  game,
  seating,
  header,
  note,
  status,
  onPlay,
  ready,
  hand = game.hand,
  onArrange,
  showDiscard = false,
}: TableProps) {
  const [viewing, setViewing] = useState(showDiscard)
  const needsYou = [
    !!ready?.length && 'answer',
    game.phase.kind === 'play' && !!seating.turn?.you && 'play',
    game.phase.kind === 'choice' && !!game.phase.mine && 'choose',
    game.phase.kind === 'over' && 'over',
  ].filter((reason) => reason !== false)
  const [neededYou, setNeededYou] = useState(needsYou)
  // The open viewer would hide that the table is waiting on you.
  if (needsYou.join() !== neededYou.join()) {
    setNeededYou(needsYou)
    if (needsYou.some((reason) => !neededYou.includes(reason))) setViewing(false)
  }
  const pileButton = useRef<HTMLButtonElement>(null)
  const wasViewing = useRef(viewing)
  useEffect(() => {
    if (wasViewing.current && !viewing) pileButton.current?.focus()
    wasViewing.current = viewing
  }, [viewing])
  const bottom =
    seating.you && hand ? (
      <YourPlace
        seat={seating.you}
        hand={hand}
        onPlay={onPlay}
        ready={ready}
        onArrange={onArrange}
      />
    ) : (
      <div className="watch-place">
        {seating.bottom && <Seat {...seating.bottom} />}
        {note}
      </div>
    )
  const mine = (seating.you && hand && seating.you.inFront) || []
  return (
    <>
      <TableFrame
        inert={viewing}
        header={header}
        opponents={seating.opponents.map((seat) => (
          <Seat key={seat.id} {...seat} />
        ))}
        center={
          <>
            <Pile kind="draw" count={game.drawCount} />
            <Pile
              kind="discard"
              count={game.discard.length}
              top={game.discard[0]}
              onOpen={() => setViewing(true)}
              open={viewing}
              openRef={pileButton}
            />
            <InFront cards={mine} />
          </>
        }
        centerStyle={frontCount(mine)}
        status={status}
        hand={bottom}
      />
      {viewing && <DiscardViewer cards={game.discard} onClose={() => setViewing(false)} />}
    </>
  )
}

function YourPlace({
  seat,
  hand,
  onPlay,
  ready,
  onArrange,
}: {
  seat: SeatInfo
  hand: readonly CardData[]
  onPlay?: (cardId: string) => void
  ready?: readonly string[]
  onArrange?: (order: string[]) => void
}) {
  const tags = seatTags(seat)
  const shown = tags.filter((tag) => tag !== 'You' && tag !== 'Your turn')
  return (
    <div className="your-place">
      {hand.length > 0 ? (
        <PlayerHand cards={hand} onPlay={onPlay} ready={ready} onArrange={onArrange} />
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
