import { Card } from './Card.tsx'
import { CardStack } from './CardStack.tsx'
import { cardLook, plural } from './cardLook.ts'

type PileProps = { kind: 'draw'; count: number } | { kind: 'discard'; count: number; top?: string }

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
    ? `Discard pile, ${plural(count)}, ${cardLook(top).name} on top`
    : `Discard pile, ${plural(count)}`
  return (
    <figure className="pile" data-pile="discard">
      {top ? (
        <div className="pile-discard">
          <Card kind={top} size="normal" label={label} />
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
