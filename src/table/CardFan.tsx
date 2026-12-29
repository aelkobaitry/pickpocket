import type { CSSProperties } from 'react'
import { plural } from './cardLook.ts'
import { fanShape } from './fan.ts'

// Another player's hand: one back per card, so the count shows at a glance. The table turns the
// cards to face the piles; the count stays upright.
// `held` cards are still on their way, so the fan shows them once they land.
export function CardFan({ count, held = 0 }: { count: number; held?: number }) {
  const shown = Math.max(0, count - held)
  const shape = fanShape(shown)
  const style = {
    '--n': Math.max(1, shown),
    '--pad': shape.pad,
    '--top': shape.top,
    '--bottom': shape.bottom,
  } as CSSProperties
  return (
    <div className="fan" role="img" aria-label={plural(count)} style={style}>
      <div className="fan-cards">
        {shown === 0 && (
          <span
            className={held > 0 ? 'card card-empty card-arriving' : 'card card-empty'}
            data-size="small"
          />
        )}
        {shape.cards.map((card, i) => (
          <span
            key={i}
            className="card card-back fan-card"
            data-size="small"
            style={
              { '--t': card.t, '--a': `${card.angle}deg`, '--drop': card.drop } as CSSProperties
            }
          />
        ))}
      </div>
      <span className="stack-count" aria-hidden="true">
        {shown}
      </span>
    </div>
  )
}
