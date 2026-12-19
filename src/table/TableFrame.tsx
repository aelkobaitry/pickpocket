import type { ReactNode } from 'react'

export const MAX_OPPONENTS = 7

// [left, top, right] counts per number of opponents, filled clockwise from your left.
const SPLITS: Record<number, [number, number, number]> = {
  0: [0, 0, 0],
  1: [0, 1, 0],
  2: [0, 2, 0],
  3: [1, 1, 1],
  4: [1, 2, 1],
  5: [1, 3, 1],
  6: [2, 2, 2],
  7: [2, 3, 2],
}

interface TableFrameProps {
  header?: ReactNode
  // In play order, starting with the seat after yours.
  opponents: ReactNode[]
  center: ReactNode
  status?: ReactNode
  hand: ReactNode
}

export function TableFrame({ header, opponents, center, status, hand }: TableFrameProps) {
  const seats = opponents.slice(0, MAX_OPPONENTS)
  const [left, top] = SPLITS[seats.length]
  const slot = (node: ReactNode, i: number) => (
    <div className="seat-slot" key={i} data-seat-index={i}>
      {node}
    </div>
  )
  const leftSlots = seats.slice(0, left).map(slot).reverse()
  const topSlots = seats.slice(left, left + top).map((node, i) => slot(node, left + i))
  const rightSlots = seats.slice(left + top).map((node, i) => slot(node, left + top + i))
  return (
    <div className="table-frame" data-opponents={seats.length}>
      {header && <header className="table-header">{header}</header>}
      <div className="table-rail">
        <div className="table-surface">
          {/* Clockwise from your left; a short landscape screen lines all seats up in one row. */}
          <div className="seats-ring">
            <div className="seats seats-left">{leftSlots}</div>
            <div className="seats seats-top">{topSlots}</div>
            <div className="seats seats-right">{rightSlots}</div>
          </div>
          <div className="table-center">{center}</div>
          {status && <div className="table-status">{status}</div>}
          <div className="table-hand">{hand}</div>
        </div>
      </div>
    </div>
  )
}
