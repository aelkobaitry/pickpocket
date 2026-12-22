import readme from '../../README.md?raw'
import deckFile from '../../config/deck.json'
import { CARD_DEFS, DEFAULT_GAME_CONFIG, RARITIES } from '../game/index.js'
import { RARITY_NAMES } from '../table/cardLook'
import { CARD_RULINGS, RULE_SECTIONS, duration, seconds } from './rulesText'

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

test('each README card line ends with the ruling How to play shows under that card', () => {
  const inDeck = CARD_DEFS.filter((def) => COPIES[def.kind] > 0)
  expect(Object.keys(CARD_RULINGS).sort()).toEqual(inDeck.map((def) => def.kind).sort())
  for (const def of inDeck) {
    const line = readme.split('\n').find((l) => l.startsWith(`- **${def.name}**: `))
    expect(line).toBeDefined()
    expect(line!.slice(line!.indexOf(' _'))).toBe(` _${CARD_RULINGS[def.kind]}_`)
  }
})

test('README’s numbers are the game’s own', () => {
  const { handSize, pileSize, minPlayers, maxPlayers } = DEFAULT_GAME_CONFIG
  const { turnMs, firstTurnMs, windowMs, choiceMs, faceUpChoiceMs, ownChoiceMs } =
    DEFAULT_GAME_CONFIG
  const phrases = [
    `for ${minPlayers} to ${maxPlayers} friends`,
    `Everyone starts with ${handSize} cards.`,
    `once at least ${minPlayers} are seated`,
    `If all ${maxPlayers} seats are taken`,
    `Everyone is dealt ${handSize} cards, and ${pileSize} more go face down in the middle as the draw pile.`,
    `A turn lasts ${seconds(turnMs)}.`,
    `Your first turn of each game lasts ${duration(firstTurnMs)}.`,
    `gets the usual ${seconds(turnMs)}.`,
    `### Answering a card: the ${windowMs / 1000}-second window`,
    `Every card played opens a ${windowMs / 1000}-second window.`,
    `Pickpocket shows you their hand; pick within ${duration(faceUpChoiceMs)}.`,
    `A face-down pick lasts ${duration(choiceMs)}.`,
    `**A rarity** (Looting Spree): ${duration(choiceMs)}.`,
    `**Giving up a card from your own hand** (City Tax): ${duration(ownChoiceMs)}, so`,
  ]
  for (const phrase of phrases) expect(readme).toContain(phrase)
})

test('README’s deck summary counts the standard deck', () => {
  const groups = RARITIES.map((rarity) => {
    const inDeck = CARD_DEFS.filter((def) => def.rarity === rarity && COPIES[def.kind] > 0)
    const copies = new Set(inDeck.map((def) => COPIES[def.kind]))
    expect(copies.size).toBeLessThanOrEqual(1)
    return { rarity, cards: inDeck.length, copies: [...copies][0] }
  }).filter((group) => group.cards > 0)
  const total = groups.reduce((sum, g) => sum + g.cards * g.copies, 0)
  const parts = groups.map(
    (g) =>
      `${g.cards} ${g.rarity} card${g.cards === 1 ? '' : 's'} with ${g.copies} ${g.copies === 1 ? 'copy' : 'copies'} each`,
  )
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  expect(readme).toContain(`The standard deck holds ${total} cards: ${list}.`)
})

test('README and How to play share the rulings beyond the card list', () => {
  const rules = RULE_SECTIONS.flatMap((section) => section.lines).join(' ')
  for (const phrase of [
    'The rest of the deck sits out that game.',
    'A Decoy Trap can cancel another Decoy Trap or a Counterattack too.',
    'your turns and picks are made for you',
    'If an extra play runs out, your turn just ends.',
    'Letting a pick from your own hand run out marks you away',
    'to look through every card in it, newest first',
  ]) {
    expect(readme).toContain(phrase)
    expect(rules).toContain(phrase)
  }
})
