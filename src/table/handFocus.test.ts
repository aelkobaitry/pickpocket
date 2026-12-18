import {
  NO_FOCUS,
  dropPick,
  focusCard,
  hoverCard,
  keepCards,
  pickedCard,
  pressCard,
  shownCard,
} from './handFocus'

const IDS = ['c1', 'c2', 'c3']

test('nothing is shown at first', () => {
  expect(shownCard(NO_FOCUS, IDS)).toBeNull()
})

test('a touch or key press picks a card, and a second press on it plays it', () => {
  for (const via of ['touch', 'key'] as const) {
    const first = pressCard(NO_FOCUS, 'c2', via)
    expect(first.play).toBe(false)
    expect(shownCard(first.focus, IDS)).toBe('c2')
    expect(pickedCard(first.focus, IDS)).toBe('c2')
    expect(pressCard(first.focus, 'c2', via).play).toBe(true)
    const other = pressCard(first.focus, 'c3', via)
    expect(other.play).toBe(false)
    expect(pickedCard(other.focus, IDS)).toBe('c3')
  }
})

test('a mouse shows a card on hover and plays it on click', () => {
  const hovered = hoverCard(NO_FOCUS, 'c1')
  expect(shownCard(hovered, IDS)).toBe('c1')
  expect(pressCard(hovered, 'c1', 'mouse')).toEqual({ focus: hovered, play: true })
  expect(shownCard(hoverCard(hovered, null), IDS)).toBeNull()
})

test('focus shows a card, and moving focus drops a pick on another card', () => {
  const picked = pressCard(NO_FOCUS, 'c1', 'key').focus
  const same = focusCard(picked, 'c1')
  expect(pickedCard(same, IDS)).toBe('c1')
  const moved = focusCard(picked, 'c2')
  expect(pickedCard(moved, IDS)).toBeNull()
  expect(shownCard(moved, IDS)).toBe('c2')
  expect(shownCard(focusCard(moved, null), IDS)).toBeNull()
})

test('hover wins over a pick, and a pick over focus', () => {
  const focus = { hovered: null, focused: 'c1', picked: 'c2' }
  expect(shownCard(focus, IDS)).toBe('c2')
  expect(shownCard({ ...focus, hovered: 'c3' }, IDS)).toBe('c3')
})

test('a card that left the hand is never shown or picked', () => {
  const focus = { hovered: 'gone', focused: null, picked: 'gone' }
  expect(shownCard(focus, IDS)).toBeNull()
  expect(pickedCard(focus, IDS)).toBeNull()
})

test('dropping a pick leaves hover and focus', () => {
  const focus = { hovered: 'c1', focused: 'c2', picked: 'c3' }
  expect(dropPick(focus)).toEqual({ hovered: 'c1', focused: 'c2', picked: null })
  expect(dropPick(NO_FOCUS)).toBe(NO_FOCUS)
})

test('a card that leaves the hand is forgotten, so it needs picking again when it comes back', () => {
  const focus = { hovered: 'c1', focused: 'c2', picked: 'c3' }
  const left = keepCards(focus, ['c1'])
  expect(left).toEqual({ hovered: 'c1', focused: null, picked: null })
  expect(pickedCard(left, IDS)).toBeNull()
  expect(shownCard(left, ['c2', 'c3'])).toBeNull()
  expect(keepCards(focus, IDS)).toBe(focus)
})
