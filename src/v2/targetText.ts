import { effectTypeOf } from '../game/index.js'
import { cardLook } from '../table/cardLook.ts'

// Cards whose name doesn't read as something you do to a player.
const ASKS: Record<string, string> = {
  'looting-spree': 'Loot who?',
  'adrenaline-rush': 'Rush who?',
  'rough-em-up': 'Rough up who?',
  'rapid-strikes': 'Strike who?',
  'blazing-uppercut': 'Uppercut who?',
  switcheroo: 'Swap with who?',
}

// The question's element id, which names it on each player it can be answered with.
export const TARGET_ASK_ID = 'target-ask'

// "Burgle who?" `again` is a card that takes two players asking for its second.
export function targetAsk(kind: string, again = false): string {
  if (effectTypeOf(kind) === 'combo') return again ? 'Discard from who?' : 'Take from who?'
  return ASKS[kind] ?? `${cardLook(kind).name} who?`
}
