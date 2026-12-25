import type { Spot } from './steps.ts'

// A card's middle on screen, its untransformed size and its turn, in CSS px and degrees.
export interface Place {
  x: number
  y: number
  w: number
  h: number
  rot: number
}

const seatSelector = (seat: string) => `.seat[data-seat-id="${CSS.escape(seat)}"]`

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
          ? scope.querySelector('.table-center > .seat-front')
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

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

// The box a force field fills over a player: a little more than their seat, or your hand and name,
// and never past the screen's edge.
export function fieldPlace(scope: ParentNode, seat: string, you: string | null): Box | null {
  const box = seat === you ? yourCards(scope) : boxOf(scope.querySelector(seatSelector(seat)))
  if (!box) return null
  const x = (box.left + box.right) / 2
  const y = (box.top + box.bottom) / 2
  return {
    x,
    y,
    w: Math.min((box.right - box.left) * 1.3, 2 * Math.min(x, window.innerWidth - x)),
    h: Math.min((box.bottom - box.top) * 1.35, 2 * Math.min(y, window.innerHeight - y)),
  }
}

// Your cards and your name under them. A long hand scrolls inside its box, so only what shows of it
// counts.
function yourCards(scope: ParentNode) {
  const hand = boxOf(scope.querySelector('.player-hand'))
  const cards = [...scope.querySelectorAll('.player-hand .hand > .card')].flatMap(
    (card) => boxOf(card) ?? [],
  )
  if (!hand || cards.length === 0) return boxOf(scope.querySelector('.your-place'))
  return {
    left: Math.max(hand.left, Math.min(...cards.map((c) => c.left))),
    right: Math.min(hand.right, Math.max(...cards.map((c) => c.right))),
    top: Math.min(...cards.map((c) => c.top)),
    bottom: Math.max(
      ...cards.map((c) => c.bottom),
      boxOf(scope.querySelector('.your-seat'))?.bottom ?? 0,
    ),
  }
}

function boxOf(el: Element | null) {
  const box = el?.getBoundingClientRect()
  return box && (box.width > 0 || box.height > 0) ? box : null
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

// Your hand's cards where they are now, so a card you play can lift from where it was.
export function handPlaces(scope: ParentNode): Map<string, Place> {
  const places = new Map<string, Place>()
  for (const card of scope.querySelectorAll<HTMLElement>('.player-hand [data-card-id]')) {
    const place = cardPlace(card)
    if (place) places.set(card.dataset.cardId!, place)
  }
  return places
}
