import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { Card as CardData, PlayerView } from '../game/index.js'
import { MotionLayer, NOTHING_HELD, TurnAura, WinCoins, useCoinSlide } from '../motion/index.ts'
import type { Held } from '../motion/index.ts'
import { aimedSeats } from './aimed.ts'
import { DiscardViewer } from './DiscardViewer.tsx'
import { Pile } from './Pile.tsx'
import { PlayerHand } from './PlayerHand.tsx'
import { InFront, Seat } from './Seat.tsx'
import { ShieldBadge, TurnCoin } from './SeatBadges.tsx'
import { TableFrame } from './TableFrame.tsx'
import { plural } from './cardLook.ts'
import { frontCount, seatTags, shieldTag } from './seating.ts'
import type { SeatInfo, Seating } from './seating.ts'

interface TableProps {
  game: PlayerView
  seating: Seating
  header?: ReactNode
  // Shown under the bottom seat for someone who isn't playing.
  note?: ReactNode
  // As a function it hears whether cards are still landing.
  status?: ReactNode | ((moving: boolean) => ReactNode)
  // Lies over the whole table.
  chat?: ReactNode
  onPlay?: (cardId: string) => void
  // Hand cards that can answer the open window now.
  ready?: readonly string[]
  // Your hand in the order you set, when it is ahead of the game view.
  hand?: readonly CardData[] | null
  onArrange?: (order: string[]) => void
  // Opens with the discard pile's cards on show, for the previews.
  showDiscard?: boolean
  // While a card waits for its player, the seats that can be picked are buttons.
  targets?: Targets
  // The game started while you were here, so its first cards are dealt.
  opening?: boolean
}

export interface Targets {
  ids: readonly string[]
  busy: boolean
  pick: (id: string) => void
}

export function Table({
  game,
  seating,
  header,
  note,
  status,
  chat,
  onPlay,
  ready,
  hand = game.hand,
  onArrange,
  showDiscard = false,
  targets,
  opening = false,
}: TableProps) {
  const [viewing, setViewing] = useState(showDiscard)
  const [held, setHeld] = useState<Held>(NOTHING_HELD)
  const [moving, setMoving] = useState(false)
  // A page opened on a finished game has missed the moment.
  const over = game.phase.kind === 'over'
  const [sawPlay] = useState(!over)
  const [wasOver, setWasOver] = useState(over)
  // The result waits for the last cards, which the motion layer looks for only after this render; it
  // says at once when there are none.
  if (over !== wasOver) {
    setWasOver(over)
    if (over) setMoving(true)
  }
  const winners = game.phase.kind === 'over' && !moving ? game.phase.winners : []
  const youWon = game.you !== null && winners.includes(game.you)
  const scope = useRef<HTMLDivElement>(null)
  useCoinSlide(scope, seating.turn?.id ?? null)
  const yourTurn =
    !!seating.you && game.you !== null && game.turn.seat === game.you && game.phase.kind !== 'over'
  // Each of your turns, extra ones too, starts the glow's pulse again.
  const lastTurn = game.log.findLastIndex((e) => e.type === 'turn' && e.seat === game.you)
  const yourTurnKey = lastTurn < 0 ? 'none' : (game.logStart ?? 0) + lastTurn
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
  const aimed = aimedSeats(game)
  const youHit = game.you !== null && aimed.includes(game.you)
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
        arriving={held.hand}
        frontArriving={held.front}
        hit={youHit}
      />
    ) : (
      <div className="watch-place">
        {seating.bottom && (
          <Seat
            {...seating.bottom}
            held={held.seats[seating.bottom.id]}
            arriving={held.front}
            hit={aimed.includes(seating.bottom.id)}
            won={winners.includes(seating.bottom.id)}
          />
        )}
        {note}
      </div>
    )
  // Cards still flying to the pile land on it before they show there.
  const pile = game.discard.filter((card) => !held.discard.includes(card.id))
  return (
    <div className="table-scope" ref={scope}>
      <TableFrame
        inert={viewing}
        header={header}
        aura={
          <>
            <TurnAura key={yourTurnKey} on={yourTurn} />
            <div className="hit-aura" aria-hidden="true" data-on={youHit || undefined} />
            <div className="win-aura" aria-hidden="true" data-on={youWon || undefined} />
          </>
        }
        opponents={seating.opponents.map((seat) => (
          <Seat
            key={seat.id}
            {...seat}
            held={held.seats[seat.id]}
            arriving={held.front}
            targets={targets}
            hit={aimed.includes(seat.id)}
            won={winners.includes(seat.id)}
          />
        ))}
        center={
          <>
            <Pile kind="draw" count={game.drawCount} held={held.deck} />
            <Pile
              kind="discard"
              count={pile.length}
              top={pile[0]}
              onOpen={() => setViewing(true)}
              open={viewing}
              openRef={pileButton}
            />
          </>
        }
        status={typeof status === 'function' ? status(moving) : status}
        chat={chat}
        hand={bottom}
      />
      {viewing && <DiscardViewer cards={game.discard} onClose={() => setViewing(false)} />}
      <MotionLayer
        game={game}
        asked={needsYou.includes('answer') || needsYou.includes('choose')}
        opening={opening}
        scope={scope}
        onHeld={setHeld}
        onMoving={setMoving}
      />
      {sawPlay && winners.length > 0 && <WinCoins winners={winners} you={game.you} scope={scope} />}
    </div>
  )
}

function YourPlace({
  seat,
  hand,
  onPlay,
  ready,
  onArrange,
  arriving,
  frontArriving,
  hit,
}: {
  seat: SeatInfo
  hand: readonly CardData[]
  onPlay?: (cardId: string) => void
  ready?: readonly string[]
  onArrange?: (order: string[]) => void
  arriving: readonly string[]
  frontArriving: readonly string[]
  hit: boolean
}) {
  const tags = seatTags(seat)
  const hidden = ['You', 'Your turn', shieldTag()]
  const shown = tags.filter((tag) => !hidden.includes(tag))
  // table.css lays your cards in front beside the hand, clear of it even when it fans out.
  const room = { ...frontCount(seat.inFront ?? []), '--hand-n': hand.length } as CSSProperties
  return (
    <div className="your-place" style={room} data-hit={hit || undefined}>
      <div className="your-cards">
        <InFront cards={seat.inFront} arriving={frontArriving} mine />
        {hand.length > 0 ? (
          <PlayerHand
            cards={hand}
            onPlay={onPlay}
            ready={ready}
            onArrange={onArrange}
            arriving={arriving}
          />
        ) : (
          <p className="hand-empty">
            {seat.out ? 'You’re out of cards.' : 'No cards in your hand.'}
          </p>
        )}
      </div>
      <p
        className="your-seat"
        role="group"
        aria-label={[seat.name, plural(seat.count), ...tags].join(', ')}
        data-turn={seat.turn || undefined}
      >
        <span className="your-label">
          <span className="your-name">{seat.name}</span>
          <TurnCoin seat={seat.id} on={seat.turn} />
        </span>
        <span aria-hidden="true">{[plural(seat.count), ...shown].join(' · ')}</span>
        {seat.shielded && <ShieldBadge />}
      </p>
    </div>
  )
}
