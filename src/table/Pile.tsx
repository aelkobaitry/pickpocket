import type { Ref } from 'react'
import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { CardStack } from './CardStack.tsx'
import { cardLook, plural } from './cardLook.ts'

type PileProps =
  // `held` cards have still to be dealt from it, so it shows them until then.
  | { kind: 'draw'; count: number; held?: number }
  | {
      kind: 'discard'
      count: number
      top?: Pick<CardData, 'kind' | 'art'> | null
      onOpen?: () => void
      open?: boolean
      openRef?: Ref<HTMLButtonElement>
    }

export function Pile(props: PileProps) {
  const { kind, count } = props
  if (kind === 'draw') {
    return (
      <figure className="pile" data-pile="draw">
        <CardStack
          count={count + (props.held ?? 0)}
          size="normal"
          label={`Draw pile, ${plural(count)}`}
        />
        <figcaption className="pile-caption">Deck</figcaption>
      </figure>
    )
  }
  const top = count > 0 ? props.top : undefined
  const label = top
    ? `Discard pile, ${plural(count)}, ${cardLook(top.kind).name} on top`
    : `Discard pile, ${plural(count)}`
  const { onOpen } = props
  const face = (named?: string) =>
    top ? (
      <div className="pile-discard">
        <Card kind={top.kind} art={top.art} size="normal" label={named} />
        <span className="stack-count" aria-hidden="true">
          {count}
        </span>
      </div>
    ) : (
      <div className="stack" data-size="normal" role="img" aria-label={named}>
        <span className="card card-empty" data-size="normal" />
      </div>
    )
  return (
    <figure className="pile" data-pile="discard">
      {onOpen ? (
        <button
          ref={props.openRef}
          type="button"
          className="pile-open"
          aria-label={top ? `${label}: look through it` : label}
          aria-haspopup="dialog"
          aria-expanded={props.open ?? false}
          // Not disabled: the pile can empty while its viewer is open, and focus comes back here.
          aria-disabled={!top || undefined}
          onClick={top ? onOpen : undefined}
        >
          <span className="pile-open-face" aria-hidden="true">
            {face()}
          </span>
        </button>
      ) : (
        face(label)
      )}
      <figcaption className="pile-caption">Discard</figcaption>
    </figure>
  )
}
