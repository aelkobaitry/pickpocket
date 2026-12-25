import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { plural } from './cardLook.ts'
import { NO_FOCUS, dropPick, hoverCard, keepCards, pickedCard, shownCard } from './handFocus.ts'
import type { HandFocus } from './handFocus.ts'

interface DiscardViewerProps {
  // Newest first.
  cards: readonly CardData[]
  onClose: () => void
}

function cardIdOf(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null
}

export function DiscardViewer({ cards, onClose }: DiscardViewerProps) {
  const [focus, setFocusState] = useState(NO_FOCUS)
  const current = useRef(NO_FOCUS)
  const panel = useRef<HTMLElement>(null)
  const pressedBackdrop = useRef(false)
  const mouse = useRef(false)
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })
  const ids = cards.map((card) => card.id)
  const idsKey = ids.join('\n')
  const shown = shownCard(focus, ids)
  const picked = pickedCard(focus, ids)
  const enlarged = cards.find((card) => card.id === shown)

  function setFocus(next: (focus: HandFocus) => HandFocus) {
    current.current = next(current.current)
    setFocusState(current.current)
  }

  // A card drawn back out of the pile can't stay enlarged.
  useEffect(() => {
    setFocus((f) => keepCards(f, idsKey.split('\n')))
  }, [idsKey])

  useEffect(() => {
    panel.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      if (current.current.picked !== null) setFocus(dropPick)
      else close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // A mouse has the card it points at on show already, so its click does nothing.
  function onCardClick(id: string, event: ReactMouseEvent) {
    if (event.detail !== 0 && mouse.current) return
    // The card a mouse last pointed at would otherwise stay on show over the one picked.
    setFocus((f) => ({ ...f, hovered: null, picked: f.picked === id ? null : id }))
  }

  function onPanelClick(event: ReactMouseEvent) {
    if (cardIdOf(event.target) === null) setFocus(dropPick)
  }

  // The last card pointed at stays on show, so nothing blinks between cards or at the pile's edge.
  function onPointerOver(event: ReactPointerEvent) {
    const id = cardIdOf(event.target)
    if (event.pointerType === 'mouse' && id !== null) setFocus((f) => hoverCard(f, id))
  }

  return (
    <div
      className="discard-viewer"
      onPointerDown={(event) => {
        mouse.current = event.pointerType === 'mouse'
        pressedBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // A press that starts in the panel and ends outside it is not a tap outside.
        if (event.target === event.currentTarget && pressedBackdrop.current) onClose()
      }}
    >
      <section
        ref={panel}
        className="discard-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="discard-heading"
        aria-describedby="discard-hint"
        tabIndex={-1}
        onClick={onPanelClick}
      >
        <div className="discard-top">
          <h2 id="discard-heading" className="discard-heading">
            Discard pile <span className="discard-count">{plural(cards.length)}</span>
          </h2>
          <button type="button" className="button button-small discard-close" onClick={onClose}>
            Close
          </button>
        </div>
        <p id="discard-hint" className="discard-hint">
          {cards.length > 0 ? (
            <>
              Newest first. <span className="discard-hint-mouse">Point at</span>
              <span className="discard-hint-touch">Tap</span> a card to see it larger.
            </>
          ) : (
            'The discard pile is empty.'
          )}
        </p>
        {cards.length > 0 && (
          <div className="discard-body">
            <div
              className="discard-cards"
              role="group"
              aria-label="Cards in the discard pile, newest first"
              onPointerOver={onPointerOver}
            >
              {cards.map((card) => (
                <Card
                  key={card.id}
                  cardId={card.id}
                  kind={card.kind}
                  art={card.art}
                  selected={picked === card.id}
                  onClick={(event) => onCardClick(card.id, event)}
                />
              ))}
            </div>
            <div
              className="discard-detail"
              aria-hidden="true"
              data-shown={enlarged ? '' : undefined}
              data-picked={enlarged && enlarged.id === picked ? '' : undefined}
              data-card-kind={enlarged?.kind}
            >
              {enlarged ? (
                <Card kind={enlarged.kind} art={enlarged.art} size="large" />
              ) : (
                <span className="card card-empty" data-size="large" />
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
