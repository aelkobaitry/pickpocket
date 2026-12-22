// Every name keeps the coin's room, so nothing shifts as the turn moves round the table. The label
// already says whose turn it is, so the coin is only for the eye.
export function TurnCoin({ seat, on }: { seat?: string; on: boolean }) {
  return (
    <span className="turn-coin" aria-hidden="true" data-coin-seat={seat} data-on={on || undefined}>
      <svg viewBox="0 0 20 20" focusable="false">
        <path d="M10 3.8 11.6 8.2 16.3 8.4 12.6 11.2 13.9 15.7 10 13.2 6.1 15.7 7.4 11.2 3.7 8.4 8.4 8.2Z" />
      </svg>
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
