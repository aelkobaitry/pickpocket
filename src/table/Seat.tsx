import { CardStack } from './CardStack.tsx'
import { plural } from './cardLook.ts'

interface SeatProps {
  name: string
  count: number
  turn?: boolean
  host?: boolean
  away?: boolean
  out?: boolean
  shielded?: boolean
}

export function Seat({ name, count, turn, host, away, out, shielded }: SeatProps) {
  const tags = [
    turn && 'Their turn',
    host && 'Host',
    shielded && 'Shielded',
    away && 'Away',
    out && 'Out',
  ].filter((tag): tag is string => !!tag)
  return (
    <div
      className="seat"
      role="group"
      aria-label={[name, plural(count), ...tags].join(', ')}
      data-turn={turn || undefined}
      data-away={away || undefined}
      data-out={out || undefined}
    >
      <CardStack count={count} size="small" />
      <span className="seat-name">{name}</span>
      {tags.length > 0 && (
        <span className="seat-tags" aria-hidden="true">
          {tags.filter((tag) => tag !== 'Their turn').join(' · ')}
        </span>
      )}
    </div>
  )
}
