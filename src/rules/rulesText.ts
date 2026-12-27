import { DEFAULT_GAME_CONFIG } from '../game/index.js'

export interface RuleSection {
  title: string
  lines: string[]
}

export function duration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60
    return `${minutes} minute${minutes === 1 ? '' : 's'}`
  }
  return `${seconds} second${seconds === 1 ? '' : 's'}`
}

// A turn reads as 60 seconds, not 1 minute, in the README and docs/rules.md too.
export const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`

const {
  handSize,
  pileSize,
  minPlayers,
  maxPlayers,
  turnMs,
  firstTurnMs,
  windowMs,
  choiceMs,
  faceUpChoiceMs,
  ownChoiceMs,
} = DEFAULT_GAME_CONFIG

// Every fact in the README's "How to play", in fewer words; readme.test.ts holds the numbers to it.
export const RULE_SECTIONS: readonly RuleSection[] = [
  {
    title: 'The table',
    lines: [
      `Pickpocket is for ${minPlayers} to ${maxPlayers} players. Each game has a room of its own, named after whoever made it.`,
      `Pick a nickname, then create a room, join one from the list or enter a friend’s code. The host, the player seated longest, starts the game once ${minPlayers} are seated.`,
      `If a game is on, you get a seat in the next one. If all ${maxPlayers} seats are taken, you watch until one frees up.`,
      'A room closes when its last player leaves.',
    ],
  },
  {
    title: 'Winning',
    lines: [
      `Everyone is dealt ${handSize} cards, and ${pileSize} more go face down as the draw pile. The rest of the deck sits out that game.`,
      'Anyone with no cards when a turn ends is out. Running out in the middle of a turn isn’t.',
      'The last player holding cards wins. Players who go out together at the end tie.',
    ],
  },
  {
    title: 'Your turn',
    lines: [
      'Draw a card if the pile has any, then play one card. Some cards let you play more.',
      `A turn lasts ${seconds(turnMs)}. Your first turn of each game lasts ${duration(firstTurnMs)}. An extra play in a turn (after Adrenaline Rush, say) gets the usual ${seconds(turnMs)}.`,
      'If your time runs out before you’ve played, a random card from your hand is played at a random player, and you’re marked away: your turns and picks are made for you until you’re back. If an extra play runs out, your turn just ends.',
      'On a phone, tap a card to see it larger and tap it again to play it. With a mouse, point at a card to see it larger and click to play it. A card aimed at a player then asks you which one, unless only one can be hit.',
    ],
  },
  {
    title: 'Answering a card',
    lines: [
      `Every card played opens a ${duration(windowMs)} window. Anyone may cancel it with a Decoy Trap, and a player it hits may turn it back with a Counterattack.`,
      'A Decoy Trap can cancel another Decoy Trap or a Counterattack too.',
      'A card in your hand that can answer rises and glows.',
    ],
  },
  {
    title: 'Picks',
    lines: [
      'Cards that take random cards from a hand have you pick face down: you see that player’s cards as backs, in the order they arranged them, and get the ones you pick.',
      `Pickpocket shows you another player’s hand face up and gives you ${duration(faceUpChoiceMs)} to pick.`,
      `A face-down pick from another player’s hand, or a pick of a rarity, takes ${duration(choiceMs)}.`,
      `Giving up a card from your own hand, for City Tax, gives you ${duration(ownChoiceMs)} to choose.`,
      'A pick that runs out is made at random. Letting a pick from your own hand run out marks you away, the same as letting your turn run out.',
    ],
  },
  {
    title: 'Your hand and the discard pile',
    lines: [
      'Drag a card to arrange your hand, any time, even on someone else’s turn. On a phone, press and hold it first. New cards go to the right end.',
      'The order is also where your cards sit when someone picks from you face down, so you can bluff.',
      'Tap or click the discard pile to look through every card in it, newest first.',
    ],
  },
]

// In italics after each card's line in the README; the rule book shows only the printed text.
export const CARD_RULINGS: Readonly<Record<string, string>> = {
  pickpocket: `You see their hand face up and pick within ${duration(faceUpChoiceMs)}.`,
  burgle: 'A face-down pick.',
  burn: 'A face-down pick.',
  'city-tax': `Each player has ${duration(ownChoiceMs)} to choose.`,
  scavenge: 'If the pile holds fewer, you take what is there.',
  'decoy-trap':
    'It cancels the card or answer just before it, another Decoy Trap or a Counterattack included.',
  'giant-shield':
    'Group cards included. It lies face up in front of you until your next turn starts.',
  'adrenaline-rush': `A face-down pick; the extra play gets its own ${seconds(turnMs)}.`,
  'looting-spree':
    'Pick a rarity, then a face-down card, again and again while it matches and they hold cards. You can’t stop early.',
  apprehend: 'A face-down pick; the skipped turn includes its draw.',
  'rough-em-up': 'Pick 2 face down to discard, then, if they still hold more than you, 1 to steal.',
  purify: 'You pick only as many face-down cards as leave them 3.',
  'corpse-explosion':
    'It goes off in rounds, Explosion 1, 2, 3: each round you pick one face-down card from each player it hits, and it goes off again if a round leaves someone with none.',
  'raise-dead': 'If the pile holds fewer, you take what is there.',
  counterattack:
    'Its player becomes the only target, even of a group card, and you make the card’s choices. They may Counterattack back.',
  'no-retreat': 'The second play is optional: you may end your turn after one.',
  'dual-wield': 'It can’t be paired with a Decoy Trap, a Counterattack or another Dual Wield.',
  'tactical-planning':
    'No extra turn now: next time round you take two turns in a row, each with its own draw and full time. Two of them stack.',
}
