// Matches --card-ratio in index.css.
export const CARD_RATIO = 1.4

export interface FanCard {
  // Where the card sits along the fan, 0 at one end and 1 at the other.
  t: number
  // Degrees, clockwise.
  angle: number
  // How far the card sits below the middle of the arc, in card widths.
  drop: number
}

export interface FanShape {
  cards: FanCard[]
  // Card widths from each end of the fan to the bottom middle of the end card.
  pad: number
  // Card widths the fan reaches above and below the bottom middle of the middle card.
  top: number
  bottom: number
}

const STEP = 7
const SPREAD = 32
// Card widths from the cards' bottom edge down to the point the arc curves around.
const RADIUS = 3

// Another player's hand: card backs on a small arc, each rotated about its bottom middle.
export function fanShape(count: number): FanShape {
  const n = Math.max(0, Math.floor(count))
  const spread = n > 1 ? Math.min(SPREAD, (n - 1) * STEP) : 0
  const cards = Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0.5
    const angle = round((t - 0.5) * spread)
    return { t: round(t), angle, drop: round(RADIUS * (1 - Math.cos(rad(angle)))) }
  })
  const edge = rad(spread / 2)
  let top = CARD_RATIO
  let bottom = 0
  for (const card of cards.length > 0 ? cards : [{ t: 0.5, angle: 0, drop: 0 }]) {
    const a = rad(card.angle)
    for (const [x, y] of [
      [-0.5, -CARD_RATIO],
      [0.5, -CARD_RATIO],
      [-0.5, 0],
      [0.5, 0],
    ]) {
      const down = x * Math.sin(a) + y * Math.cos(a) + card.drop
      top = Math.max(top, -down)
      bottom = Math.max(bottom, down)
    }
  }
  return {
    cards,
    pad: round(0.5 * Math.cos(edge) + CARD_RATIO * Math.sin(edge)),
    top: round(top),
    bottom: round(bottom),
  }
}

function rad(degrees: number): number {
  return (degrees * Math.PI) / 180
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000
}
