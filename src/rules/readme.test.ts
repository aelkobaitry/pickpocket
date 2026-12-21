import readme from '../../README.md?raw'
import deckFile from '../../config/deck.json'
import { CARD_DEFS, RARITIES } from '../game/index.js'
import { RARITY_NAMES } from '../table/cardLook'

const COPIES: Record<string, number> = deckFile.cards

// The README's card list is copied by hand, so this keeps it from drifting from the card data.
function rarityList(rarity: string): string {
  const heading = new RegExp(`^### ${rarity}: (\\d+) cop(?:y|ies) each$`, 'm')
  const found = heading.exec(readme)
  if (!found) throw new Error(`README has no "### ${rarity}: N copies each" heading`)
  const rest = readme.slice(found.index + found[0].length)
  const next = rest.search(/^#{1,3} /m)
  return found[1] + '\n' + (next < 0 ? rest : rest.slice(0, next))
}

test('README lists every card in the standard deck with its text, under its rarity', () => {
  for (const rarity of RARITIES) {
    const inDeck = CARD_DEFS.filter((def) => def.rarity === rarity && COPIES[def.kind] > 0)
    if (inDeck.length === 0) continue
    const [copies, ...lines] = rarityList(RARITY_NAMES[rarity]).split('\n')
    const listed = lines.filter((line) => line.startsWith('- **'))
    expect(listed.map((line) => /^- \*\*(.+?)\*\*/.exec(line)![1])).toEqual(
      inDeck.map((def) => def.name),
    )
    for (const [i, def] of inDeck.entries()) {
      expect(listed[i]).toContain(`- **${def.name}**: ${def.text}`)
      expect(COPIES[def.kind]).toBe(Number(copies))
    }
  }
})

test('README names every switched-off card and gives the standard deck’s size', () => {
  for (const def of CARD_DEFS.filter((d) => COPIES[d.kind] === 0)) {
    expect(readme).toContain(def.name)
    expect(readme).toContain(`\`${def.kind}\``)
  }
  const total = Object.values(COPIES).reduce((sum, n) => sum + n, 0)
  expect(readme).toContain(`The standard deck holds ${total} cards`)
})
