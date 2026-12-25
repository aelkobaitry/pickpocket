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
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
  // A button whose presses the hand around it handles.
  interactive?: boolean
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
  onClick,
  interactive = false,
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
    ...(ready ? { 'data-ready': '' } : {}),
  }
  let content: ReactNode = null
  if (look && pic) {
    content = (
      <>
        <span className="card-art" aria-hidden="true">
          <img
            key={pic.src}
            ref={markLoaded}
            src={pic.src}
            alt=""
            decoding="async"
            draggable={false}
            onLoad={(event) => {
              loaded.add(pic.src)
              event.currentTarget.dataset.loaded = ''
            }}
            onError={(event) => {
              event.currentTarget.dataset.failed = ''
            }}
          />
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

  if (onClick || interactive) {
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

// Pictures that have shown once on this page.
const loaded = new Set<string>()

// Set on the element itself so a card needn't render again. A picture seen before shows at once: a
// card that lands, or the next one you point at, mustn't blink through its placeholder.
function markLoaded(img: HTMLImageElement | null) {
  if (!img) return
  const known = loaded.has(img.getAttribute('src') ?? '')
  if (known) img.decoding = 'sync'
  if (known || (img.complete && img.naturalWidth > 0)) img.dataset.loaded = ''
}

function fit(text: string, long: number): 'long' | undefined {
  return text.length > long ? 'long' : undefined
}

function textFit(text: string): 'long' | 'mid' | undefined {
  return fit(text, LONG_TEXT) ?? (text.length > MID_TEXT ? 'mid' : undefined)
}
