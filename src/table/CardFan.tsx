import type { CSSProperties } from 'react'
import { plural } from './cardLook.ts'

// Another player's hand: one back per card, so the count shows at a glance.
export function CardFan({ count }: { count: number }) {
  const style = { '--n': Math.max(1, count) } as CSSProperties
  return (
    <div className="fan" role="img" aria-label={plural(count)} style={style}>
      {count === 0 && <span className="card card-empty" data-size="small" />}
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="card card-back fan-card"
          data-size="small"
          style={{ '--i': i } as CSSProperties}
        />
      ))}
      <span className="stack-count" aria-hidden="true">
        {count}
      </span>
    </div>
  )
}
