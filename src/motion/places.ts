import type { Spot } from './steps.ts'

// A card's middle on screen, its untransformed size and its turn, in CSS px and degrees.
export interface Place {
  x: number
  y: number
  w: number
  h: number
  rot: number
}

export const seatSelector = (seat: string) => `.seat[data-seat-id="${CSS.escape(seat)}"]`

// Where a spot is on the table now. Null when it isn't on screen, so its flight is skipped.
export function placeOf(
  scope: ParentNode,
  spot: Spot,
  you: string | null,
  cardId?: string,
): Place | null {
  switch (spot.at) {
    case 'deck':
      return cardPlace(scope.querySelector('[data-pile="draw"] .stack'))
    case 'discard':
      return cardPlace(scope.querySelector('[data-pile="discard"] .card'))
    case 'front': {
      const front =
        spot.seat === you
          ? scope.querySelector('.your-cards > .seat-front')
          : scope.querySelector(`${seatSelector(spot.seat)} .seat-front`)
      const last = front?.lastElementChild ?? null
      return cardPlace(last) ?? placeOf(scope, { at: 'seat', seat: spot.seat }, you)
    }
    case 'seat': {
      if (spot.seat === you) {
        const card = cardId
          ? scope.querySelector(`.player-hand [data-card-id="${CSS.escape(cardId)}"]`)
          : null
        if (card) return cardPlace(card)
        const hand = scope.querySelector('.player-hand .hand')
        const whole = hand ? cardPlace(hand.firstElementChild, hand, 0) : null
        return whole ?? cardPlace(scope.querySelector('.your-place'), undefined, 0)
      }
      const seat = scope.querySelector(seatSelector(spot.seat))
      const cards = seat?.querySelector('.fan-cards') ?? null
      if (!cards) return null
      const one = cards.querySelector('.card')
      return cardPlace(one, cards, turnOf(cards))
    }
  }
}

// The middle of the table, where a played card shows large for everyone to read.
export function centerPlace(scope: ParentNode): Place | null {
  const center = scope.querySelector('.table-center')
  if (!center) return null
  const box = center.getBoundingClientRect()
  const root = getComputedStyle(document.documentElement)
  const large = Number.parseFloat(root.getPropertyValue('--card-w-large')) || 168
  const ratio = Number.parseFloat(root.getPropertyValue('--card-ratio')) || 1.4
  const w = Math.min(large, window.innerWidth * 0.44, (window.innerHeight * 0.4) / ratio)
  return { x: box.left + box.width / 2, y: box.top + box.height / 2, w, h: w * ratio, rot: 0 }
}

const LOST_GAP = 10

// Where cards taken from you stop to be read: side by side over the middle of the table, as large as a
// played card if they fit, in as many rows as keep them largest.
export function lostPlaces(center: Place, count: number): Place[] {
  const ratio = center.h / center.w
  const wide = window.innerWidth * 0.94
  const high = window.innerHeight * 0.56
  let best = { w: 0, across: 1 }
  for (let rows = 1; rows <= count; rows++) {
    const across = Math.ceil(count / rows)
    const w = Math.min(
      center.w,
      (wide - LOST_GAP * (across - 1)) / across,
      (high - LOST_GAP * (rows - 1)) / rows / ratio,
    )
    if (w > best.w) best = { w, across }
  }
  const { w, across } = best
  const h = w * ratio
  const rows = Math.ceil(count / across)
  const half = (rows * h + (rows - 1) * LOST_GAP) / 2
  const y = Math.min(Math.max(center.y, half + LOST_GAP), window.innerHeight - half - LOST_GAP)
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / across)
    const inRow = Math.min(across, count - row * across)
    return {
      x: window.innerWidth / 2 + ((i % across) - (inRow - 1) / 2) * (w + LOST_GAP),
      y: y - half + h / 2 + row * (h + LOST_GAP),
      w,
      h,
      rot: 0,
    }
  })
}

// Every match that shows, where it is on screen.
export function boxesOf(scope: ParentNode, selector: string): DOMRect[] {
  return [...scope.querySelectorAll(selector)]
    .map((el) => el.getBoundingClientRect())
    .filter((box) => box.width > 0 && box.height > 0)
}

// The cards that show, each turned as it is on screen.
export function cardRects(scope: ParentNode, selector: string): Place[] {
  return [...scope.querySelectorAll(selector)].flatMap(
    (card) => cardPlace(card, card, turnOver(card)) ?? [],
  )
}

// How far something is turned on screen, its own turn and those of everything it is in.
export function turnOver(el: Element | null): number {
  let sum = 0
  for (let at = el; at; at = at.parentElement) sum += turnOf(at)
  return sum
}

// `sized` gives the card's size, `at` (if other) its middle.
function cardPlace(sized: Element | null, at: Element | null = sized, rot?: number): Place | null {
  if (!sized || !at) return null
  const box = at.getBoundingClientRect()
  if (box.width === 0 && box.height === 0) return null
  const el = sized as HTMLElement
  const w = el.offsetWidth || box.width
  const h = el.offsetHeight || box.height
  return {
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
    w,
    h,
    rot: rot ?? turnOf(sized),
  }
}

function turnOf(el: Element): number {
  const turn = getComputedStyle(el).rotate
  return turn && turn !== 'none' ? Number.parseFloat(turn) || 0 : 0
}

// A raised card's scale; its turn is the separate `rotate`.
function growOf(card: Element): number {
  const grow = /^matrix\(([^,]+)/.exec(getComputedStyle(card).transform)?.[1]
  return Number.parseFloat(grow ?? '') || 1
}

// Your hand's cards where they are now, as large as they show, so a card you play lifts from there.
export function handPlaces(scope: ParentNode): Map<string, Place> {
  const places = new Map<string, Place>()
  for (const card of scope.querySelectorAll<HTMLElement>('.player-hand [data-card-id]')) {
    const place = cardPlace(card)
    if (!place) continue
    const grow = growOf(card)
    places.set(card.dataset.cardId!, { ...place, w: place.w * grow, h: place.h * grow })
  }
  return places
}
