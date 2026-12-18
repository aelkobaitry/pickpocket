import { render, screen } from '@testing-library/react'
import { CARD_DEFS } from '../game/index.js'
import Preview from './Preview'

test.each([
  ['3', 2],
  ['8', 7],
])('the %s-player table shows every opponent and a full hand', (mode, opponents) => {
  render(<Preview mode={mode} />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(hand.querySelectorAll('button.card')).toHaveLength(CARD_DEFS.length)
  expect(document.querySelectorAll('.seat-slot')).toHaveLength(opponents)
})

test('fewer than three players shows the smallest real game', () => {
  render(<Preview mode="2" />)
  expect(document.querySelectorAll('.seat-slot')).toHaveLength(2)
})

test('the cards page shows each card in every size', () => {
  render(<Preview mode="cards" />)
  expect(document.querySelectorAll('.card-face')).toHaveLength(CARD_DEFS.length * 3)
})
