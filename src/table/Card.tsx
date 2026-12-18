import type { ReactNode } from 'react'
import { cardLabel, cardLook } from './cardLook.ts'
import type { CardSize } from './cardLook.ts'

interface CardProps {
  // Leave out, or set faceDown, for a card back.
  kind?: string
  faceDown?: boolean
  size?: CardSize
  onClick?: () => void
  disabled?: boolean
  selected?: boolean
  label?: string
  className?: string
}

export function Card({
  kind,
  faceDown = false,
  size = 'normal',
  onClick,
  disabled = false,
  selected,
  label,
  className,
}: CardProps) {
  const up = kind !== undefined && !faceDown
  const look = up ? cardLook(kind) : null
  const classes = ['card', up ? 'card-face' : 'card-back', className].filter(Boolean).join(' ')
  const ariaLabel = label ?? (up ? cardLabel(kind) : 'Face-down card')
  const data = {
    'data-size': size,
    'data-face': up ? 'up' : 'down',
    ...(look ? { 'data-kind': kind, 'data-effect': look.effect } : {}),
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
        onClick={onClick}
        {...data}
      >
        {content}
      </button>
    )
  }
  return (
    <div className={classes} role="img" aria-label={ariaLabel} {...data}>
      {content}
    </div>
  )
}
