import { CARD_DEFS, needsTarget } from '../game/index.js'
import { targetAsk } from './targetText'

test('a card asks who in a few words', () => {
  expect(targetAsk('burgle')).toBe('Burgle who?')
  expect(targetAsk('looting-spree')).toBe('Loot who?')
  expect(targetAsk('full-combo')).toBe('Take from who?')
  expect(targetAsk('full-combo', true)).toBe('Discard from who?')
})

test('every card that takes a player has a question short enough for one line on a phone', () => {
  for (const { kind } of CARD_DEFS.filter((def) => needsTarget(def.kind))) {
    expect(targetAsk(kind)).toMatch(/ who\?$/)
    expect(targetAsk(kind).length).toBeLessThanOrEqual(18)
  }
})
