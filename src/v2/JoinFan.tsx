import type { CSSProperties } from 'react'
import { CARD_DEFS } from '../game/index.js'
import { Card } from '../table/index.ts'

const KINDS = ['burgle', 'raise-dead', 'pickpocket', 'corpse-explosion', 'city-tax']

export function JoinFan() {
  const kinds = KINDS.filter((kind) => CARD_DEFS.some((def) => def.kind === kind))
  return (
    <div className="join-fan" aria-hidden="true">
      {kinds.map((kind, i) => (
        <Card
          key={kind}
          kind={kind}
          style={{ '--i': i - (kinds.length - 1) / 2 } as CSSProperties}
        />
      ))}
    </div>
  )
}
