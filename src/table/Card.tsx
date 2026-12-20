import type { CSSProperties, MouseEvent, ReactNode } from 'react'
import type { Card as CardData } from '../game/index.js'
import { artFor } from './cardArt.ts'
import { RARITY_NAMES, cardLabel, cardLook } from './cardLook.ts'
import type { CardSize } from './cardLook.ts'

// So the longest name and rules still fit the enlarged face.
const LONG_NAME = 14
const MID_TEXT = 60
const LONG_TEXT = 105

interface CardProps {
  // Leave out, or set faceDown, for a card back.
  kind?: string
  art?: CardData['art']
  faceDown?: boolean
  size?: CardSize
  // A card the player can't enlarge shows its name over the art.
  named?: boolean
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  disabled?: boolean
  unavailable?: boolean
  selected?: boolean
  // A card in your hand that can answer the open window now.
  ready?: boolean
  label?: string
  title?: string
  className?: string
  style?: CSSProperties
  // Set on a card in a hand, so the hand can tell which card an event came from.
  cardId?: string
}

export function Card({
  kind,
  art,
  faceDown = false,
  size = 'normal',
  named = false,
  onClick,
  disabled = false,
  unavailable = false,
  selected,
  ready = false,
  label,
  title,
  className,
  style,
  cardId,
}: CardProps) {
  const up = kind !== undefined && !faceDown
  const look = up ? cardLook(kind) : null
  const pic = up ? artFor(kind, art) : null
  const classes = ['card', up ? 'card-face' : 'card-back', className].filter(Boolean).join(' ')
  const ariaLabel = label ?? (up ? cardLabel(kind) : 'Face-down card')
  const data = {
    'data-size': size,
    'data-face': up ? 'up' : 'down',
    ...(cardId === undefined ? {} : { 'data-card-id': cardId }),
    ...(look ? { 'data-kind': kind, 'data-effect': look.effect } : {}),
    ...(look?.rarity ? { 'data-rarity': look.rarity } : {}),
    ...(pic ? { 'data-art': pic.full ? 'full' : 'card' } : {}),
    ...(pic && named ? { 'data-named': '' } : {}),
    ...(ready ? { 'data-ready': '' } : {}),
  }
  let content: ReactNode = null
  if (look && pic) {
    content = (
      <>
        <span className="card-art" aria-hidden="true">
          <img src={pic.src} alt="" decoding="async" draggable={false} />
        </span>
        <span className="card-name" data-fit={fit(look.name, LONG_NAME)}>
          {look.name}
        </span>
        {look.rarity && (
          <span className="card-rarity" aria-hidden="true">
            {RARITY_NAMES[look.rarity]}
          </span>
        )}
        {look.text && (
          <span className="card-text" data-fit={textFit(look.text)}>
            {look.text}
          </span>
        )}
      </>
    )
  } else if (look) {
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
        title={title}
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
    <div
      className={classes}
      role="img"
      aria-label={ariaLabel}
      title={title}
      style={style}
      {...data}
    >
      {content}
    </div>
  )
}

function fit(text: string, long: number): 'long' | undefined {
  return text.length > long ? 'long' : undefined
}

function textFit(text: string): 'long' | 'mid' | undefined {
  return fit(text, LONG_TEXT) ?? (text.length > MID_TEXT ? 'mid' : undefined)
}
