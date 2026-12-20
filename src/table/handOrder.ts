// Arranging your hand: where a dragged card lands, how the others make room for it, and how an
// order you set is kept while the server catches up.

export function moveCard(ids: readonly string[], from: number, to: number): string[] {
  const next = ids.slice()
  if (from < 0 || from >= ids.length) return next
  const [card] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, card)
  return next
}

// centers: each card's middle along the row, in hand order, before the drag began.
export function insertionIndex(centers: readonly number[], from: number, x: number): number {
  let index = 0
  for (const [i, center] of centers.entries()) {
    if (i !== from && center < x) index++
  }
  return index
}

// How many places a card that isn't being dragged moves to open the gap: -1 left, 1 right.
export function shiftOf(index: number, from: number, to: number): number {
  if (index === from) return 0
  if (from < to && index > from && index <= to) return -1
  if (to < from && index >= to && index < from) return 1
  return 0
}

export function stepOf(centers: readonly number[]): number {
  return centers.length > 1 ? (centers.at(-1)! - centers[0]) / (centers.length - 1) : 0
}

// The local order for the cards still held, then any new cards in the server's order, so a card
// that arrives while your change is on its way lands at the right end as the server puts it.
export function reconcileOrder(local: readonly string[], server: readonly string[]): string[] {
  const held = new Set(server)
  const known = new Set(local)
  return [...local.filter((id) => held.has(id)), ...server.filter((id) => !known.has(id))]
}

export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}
