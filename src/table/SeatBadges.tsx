import { StarIcon } from './StarIcon.tsx'

// Every name keeps the coin's room, so nothing shifts as the turn moves round the table. The label
// already says whose turn it is, so the coin is only for the eye.
export function TurnCoin({ seat, on }: { seat?: string; on: boolean }) {
  return (
    <span className="turn-coin" aria-hidden="true" data-coin-seat={seat} data-on={on || undefined}>
      <StarIcon />
    </span>
  )
}

export function ShieldBadge() {
  return (
    <span className="shield-badge" aria-hidden="true">
      <svg viewBox="0 0 12 14" focusable="false">
        <path d="M6 .8 11 2.6v4c0 3.2-2.1 5.4-5 6.6C3.1 12 1 9.8 1 6.6v-4Z" />
      </svg>
      <span className="shield-badge-word">Shielded</span>
    </span>
  )
}
