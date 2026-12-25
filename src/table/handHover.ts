// Where a card in your hand rests before the pointer raises it: its box in the row, on screen, and
// how CSS turns (`rotate`) and shifts (`translate`) it about its transform-origin.
export interface RestingCard {
  id: string
  x: number
  y: number
  w: number
  h: number
  turn: number
  shiftX: number
  shiftY: number
  originX: number
  originY: number
}

// The card resting under a point, the top one where they overlap. It never depends on which card is
// raised, so a card that rises away from the pointer can't drop again and flicker.
export function cardAt(cards: readonly RestingCard[], x: number, y: number): string | null {
  const on = cards.findLast((card) => holds(card, x, y, 0))
  // offsetLeft and its kin are whole pixels, so a card's very edge can read as just outside it.
  return (on ?? cards.findLast((card) => holds(card, x, y, 1)))?.id ?? null
}

function holds(card: RestingCard, x: number, y: number, slack: number): boolean {
  if (card.w <= 0 || card.h <= 0) return false
  const back = (-card.turn * Math.PI) / 180
  const dx = x - card.x - card.shiftX - card.originX
  const dy = y - card.y - card.shiftY - card.originY
  const atX = dx * Math.cos(back) - dy * Math.sin(back) + card.originX
  const atY = dx * Math.sin(back) + dy * Math.cos(back) + card.originY
  return atX >= -slack && atX <= card.w + slack && atY >= -slack && atY <= card.h + slack
}

// offsetLeft and offsetTop leave transforms out, so a raised card still reads as where it rests.
export function restingCards(row: HTMLElement): RestingCard[] {
  const box = row.getBoundingClientRect()
  return [...row.querySelectorAll<HTMLElement>(':scope > [data-card-id]:not(.card-arriving)')].map(
    (card) => {
      const { rotate, translate, transformOrigin } = getComputedStyle(card)
      const [shiftX, shiftY] = lengths(translate)
      const [originX, originY] = lengths(transformOrigin)
      return {
        id: card.dataset.cardId!,
        x: box.left - row.scrollLeft + card.offsetLeft,
        y: box.top + card.offsetTop,
        w: card.offsetWidth,
        h: card.offsetHeight,
        turn: Number.parseFloat(rotate) || 0,
        shiftX,
        shiftY,
        originX,
        originY,
      }
    },
  )
}

function lengths(value: string): [number, number] {
  const [x, y] = (value ?? '').split(' ').map((part) => Number.parseFloat(part) || 0)
  return [x ?? 0, y ?? 0]
}
