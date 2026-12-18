import { plural } from './cardLook.ts'
import type { CardSize } from './cardLook.ts'

interface CardStackProps {
  count: number
  size?: CardSize
  label?: string
}

export function CardStack({ count, size = 'small', label }: CardStackProps) {
  const layers = Math.min(count, 3)
  return (
    <div className="stack" data-size={size} role="img" aria-label={label ?? plural(count)}>
      {layers === 0 && <span className="card card-empty" data-size={size} />}
      {Array.from({ length: layers }, (_, i) => (
        <span key={i} className="card card-back stack-layer" data-size={size} data-layer={i} />
      ))}
      <span className="stack-count" aria-hidden="true">
        {count}
      </span>
    </div>
  )
}
