import type { CSSProperties, ReactNode } from 'react'
import { ringPlaces, towardPiles } from './seating.ts'
import type { RingSide } from './seating.ts'

export const MAX_OPPONENTS = 5

interface TableFrameProps {
  header?: ReactNode
  // In play order, starting with the seat after yours.
  opponents: ReactNode[]
  center: ReactNode
  status?: ReactNode
  hand: ReactNode
  // For your cards in front, which `center` holds and the middle makes room for.
  centerStyle?: CSSProperties
  // While a panel over the table is open, nothing under it can be pressed or focused.
  inert?: boolean
  // Drawn on the table, under everything on it.
  aura?: ReactNode
}

const SIDES: RingSide[] = ['left', 'top', 'right']

export function TableFrame({
  header,
  opponents,
  center,
  status,
  hand,
  centerStyle,
  inert = false,
  aura,
}: TableFrameProps) {
  const seats = opponents.slice(0, MAX_OPPONENTS)
  const places = ringPlaces(seats.length)
  const side = (name: RingSide) => {
    const here = places
      .map((place, i) => ({ ...place, i }))
      .filter((place) => place.side === name)
      .sort((a, b) => a.at - b.at)
    const nodes: ReactNode[] = []
    let from = 0
    for (const { at, i } of here) {
      nodes.push(<Gap key={`gap-${i}`} grow={at - from} />)
      nodes.push(
        <div className="seat-slot" key={i} data-seat-index={i} data-toward={towardPiles(places[i])}>
          {seats[i]}
        </div>,
      )
      from = at
    }
    if (here.length > 0) nodes.push(<Gap key="gap-end" grow={1 - from} />)
    return (
      <div
        className={`seats seats-${name}`}
        key={name}
        style={{ '--seats': Math.max(1, here.length) } as CSSProperties}
      >
        {nodes}
      </div>
    )
  }
  return (
    <div className="table-frame" data-opponents={seats.length} inert={inert || undefined}>
      {header && <header className="table-header">{header}</header>}
      <div className="table-rail">
        <div className="table-surface">
          {aura}
          {/* Clockwise from your left; a short landscape screen lines all seats up in one row. */}
          <div className="seats-ring">{SIDES.map(side)}</div>
          <div className="table-center" style={centerStyle}>
            {center}
          </div>
          {/* Only a computer's layout draws this box: the status sits beside the hand there. */}
          <div className="table-foot">
            {status && <div className="table-status">{status}</div>}
            <div className="table-hand">{hand}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Gap({ grow }: { grow: number }) {
  return <span className="seat-gap" aria-hidden="true" style={{ flexGrow: grow }} />
}
