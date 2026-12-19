import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import { RARITY_NAMES, cardLabel, cardLook } from './cardLook.ts'
import type { CardSize } from './cardLook.ts'

interface CardProps {
  // Leave out, or set faceDown, for a card back.
  kind?: string
  faceDown?: boolean
  size?: CardSize
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  disabled?: boolean
  unavailable?: boolean
  selected?: boolean
  label?: string
  className?: string
  style?: CSSProperties
  // Set on a card in a hand, so the hand can tell which card an event came from.
  cardId?: string
}

export function Card({
  kind,
  faceDown = false,
  size = 'normal',
  onClick,
  disabled = false,
  unavailable = false,
  selected,
  label,
  className,
  style,
  cardId,
}: CardProps) {
  const up = kind !== undefined && !faceDown
  const look = up ? cardLook(kind) : null
  const classes = ['card', up ? 'card-face' : 'card-back', className].filter(Boolean).join(' ')
  const ariaLabel = label ?? (up ? cardLabel(kind) : 'Face-down card')
  const data = {
    'data-size': size,
    'data-face': up ? 'up' : 'down',
    ...(cardId === undefined ? {} : { 'data-card-id': cardId }),
    ...(look ? { 'data-kind': kind, 'data-effect': look.effect } : {}),
    ...(look?.rarity ? { 'data-rarity': look.rarity } : {}),
  }
  let content: ReactNode = null
  if (look) {
    content = (
      <>
        <span className="card-corner" aria-hidden="true">
          {look.glyph}
        </span>
        <span className="card-name">{look.name}</span>
        <span className="card-glyph" aria-hidden="true">
          {look.glyph}
        </span>
        {look.text && <span className="card-text">{look.text}</span>}
        {look.rarity && (
          <span className="card-rarity" aria-hidden="true">
            {RARITY_NAMES[look.rarity]}
          </span>
        )}
      </>
    )
  }

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        aria-label={ariaLabel}
        aria-pressed={selected}
        disabled={disabled}
        aria-disabled={unavailable || undefined}
        onClick={onClick}
        style={style}
        {...data}
      >
        {content}
      </button>
    )
  }
  return (
    <div className={classes} role="img" aria-label={ariaLabel} style={style} {...data}>
      {content}
    </div>
  )
}
