import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { CardStack } from './CardStack.tsx'
import { cardLook, plural } from './cardLook.ts'

type PileProps =
  | { kind: 'draw'; count: number }
  | { kind: 'discard'; count: number; top?: Pick<CardData, 'kind' | 'art'> | null }

export function Pile(props: PileProps) {
  const { kind, count } = props
  if (kind === 'draw') {
    return (
      <figure className="pile" data-pile="draw">
        <CardStack count={count} size="normal" label={`Draw pile, ${plural(count)}`} />
        <figcaption className="pile-caption">Deck</figcaption>
      </figure>
    )
  }
  const top = count > 0 ? props.top : undefined
  const label = top
    ? `Discard pile, ${plural(count)}, ${cardLook(top.kind).name} on top`
    : `Discard pile, ${plural(count)}`
  return (
    <figure className="pile" data-pile="discard">
      {top ? (
        <div className="pile-discard">
          <Card kind={top.kind} art={top.art} size="normal" label={label} named />
          <span className="stack-count" aria-hidden="true">
            {count}
          </span>
        </div>
      ) : (
        <div className="stack" data-size="normal" role="img" aria-label={label}>
          <span className="card card-empty" data-size="normal" />
        </div>
      )}
      <figcaption className="pile-caption">Discard</figcaption>
    </figure>
  )
}
