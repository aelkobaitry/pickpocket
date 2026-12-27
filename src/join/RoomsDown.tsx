interface RoomsDownProps {
  refreshing: boolean
  onRetry: () => void
}

export function RoomsDown({ refreshing, onRetry }: RoomsDownProps) {
  return (
    <div className="rooms-box">
      <p role="status">Can’t reach the rooms. Check your connection.</p>
      <button
        type="button"
        className="button"
        aria-disabled={refreshing || undefined}
        onClick={() => {
          if (!refreshing) onRetry()
        }}
      >
        {refreshing ? 'Trying again…' : 'Try again'}
      </button>
    </div>
  )
}
