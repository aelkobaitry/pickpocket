import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Ref } from 'react'
import { Card } from '../table/Card.tsx'
import { RARITY_NAMES } from '../table/cardLook.ts'
import { DECK_BY_RARITY, STANDARD_DECK, copiesText } from './standardDeck.ts'
import { CARD_RULINGS, RULE_SECTIONS } from './rulesText.ts'

const DECK_SIZE = STANDARD_DECK.reduce((sum, entry) => sum + entry.copies, 0)

export function HowToPlayButton({
  ref,
  onOpen,
}: {
  ref: Ref<HTMLButtonElement>
  onOpen: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="button button-small rules-open"
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      How to play
    </button>
  )
}

export function HowToPlayDialog({ onClose }: { onClose: () => void }) {
  const body = useRef<HTMLDivElement>(null)
  const pressedBackdrop = useRef(false)
  const close = useRef(onClose)
  useLayoutEffect(() => {
    close.current = onClose
  })

  useEffect(() => {
    body.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      close.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div
      className="rules-viewer"
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // A press that starts in the panel and ends outside it is not a tap outside.
        if (event.target === event.currentTarget && pressedBackdrop.current) onClose()
      }}
    >
      <section
        className="rules-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-heading"
      >
        <div className="rules-top">
          <h2 id="rules-heading" className="rules-heading">
            How to play
          </h2>
          <button type="button" className="button button-small rules-close" onClick={onClose}>
            Close
          </button>
        </div>
        {/* Focusable so arrow keys and Page Down scroll the rules. */}
        <div
          ref={body}
          className="rules-body"
          role="region"
          aria-labelledby="rules-heading"
          tabIndex={0}
        >
          {RULE_SECTIONS.map((section) => (
            <section key={section.title} className="rules-section">
              <h3>{section.title}</h3>
              {section.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </section>
          ))}
          <section className="rules-section" aria-labelledby="rules-cards-heading">
            <h3 id="rules-cards-heading">The cards</h3>
            <p>
              The standard deck holds {DECK_SIZE} cards. A card’s border shows its rarity. The card
              pool can be changed between games, so a game may hold a different mix.
            </p>
            {DECK_BY_RARITY.map(({ rarity, cards }) => (
              <section
                key={rarity}
                className="rules-rarity"
                aria-labelledby={`rules-${rarity}`}
                data-rarity={rarity}
              >
                <h4 id={`rules-${rarity}`}>{RARITY_NAMES[rarity]}</h4>
                <ul className="rules-cards" aria-label={`${RARITY_NAMES[rarity]} cards`}>
                  {cards.map(({ def, copies }) => (
                    <li key={def.kind} data-kind={def.kind}>
                      <Card kind={def.kind} size="large" />
                      <span className="rules-copies">{copiesText(copies)}</span>
                      {CARD_RULINGS[def.kind] && (
                        <p className="rules-ruling">{CARD_RULINGS[def.kind]}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </section>
        </div>
      </section>
    </div>
  )
}
