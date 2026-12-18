// Which card in your hand is enlarged. A mouse shows a card on hover and plays it on click;
// touch and keyboard pick a card with the first press and play it with the second.

export type PressVia = 'mouse' | 'touch' | 'key'

export interface HandFocus {
  hovered: string | null
  focused: string | null
  picked: string | null
}

export const NO_FOCUS: HandFocus = { hovered: null, focused: null, picked: null }

export function hoverCard(focus: HandFocus, id: string | null): HandFocus {
  return focus.hovered === id ? focus : { ...focus, hovered: id }
}

export function focusCard(focus: HandFocus, id: string | null): HandFocus {
  if (id === null) return focus.focused === null ? focus : { ...focus, focused: null }
  return { ...focus, focused: id, picked: focus.picked === id ? id : null }
}

export function pressCard(
  focus: HandFocus,
  id: string,
  via: PressVia,
): { focus: HandFocus; play: boolean } {
  if (via === 'mouse' || focus.picked === id) return { focus, play: true }
  return { focus: { ...focus, picked: id }, play: false }
}

export function dropPick(focus: HandFocus): HandFocus {
  return focus.picked === null ? focus : { ...focus, picked: null }
}

// A card that leaves the hand and comes back later starts over, unpicked.
export function keepCards(focus: HandFocus, ids: readonly string[]): HandFocus {
  const keep = (id: string | null) => (id !== null && ids.includes(id) ? id : null)
  const next = {
    hovered: keep(focus.hovered),
    focused: keep(focus.focused),
    picked: keep(focus.picked),
  }
  const same =
    next.hovered === focus.hovered && next.focused === focus.focused && next.picked === focus.picked
  return same ? focus : next
}

export function shownCard(focus: HandFocus, ids: readonly string[]): string | null {
  for (const id of [focus.hovered, focus.picked, focus.focused]) {
    if (id !== null && ids.includes(id)) return id
  }
  return null
}

export function pickedCard(focus: HandFocus, ids: readonly string[]): string | null {
  return focus.picked !== null && ids.includes(focus.picked) ? focus.picked : null
}
