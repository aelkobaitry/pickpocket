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

const {
  handSize,
  pileSize,
  minPlayers,
  maxPlayers,
  turnMs,
  firstTurnMs,
  windowMs,
  choiceMs,
  ownChoiceMs,
} = DEFAULT_GAME_CONFIG

// The same facts as the README's "How to play", in fewer words.
export const RULE_SECTIONS: readonly RuleSection[] = [
  {
    title: 'The table',
    lines: [
      `Pickpocket is for ${minPlayers} to ${maxPlayers} players. Everyone who opens the link sits at the same table.`,
      `Pick a nickname to take a seat. The host, the player seated longest, starts the game once ${minPlayers} are seated.`,
      `If a game is on, you get a seat in the next one. If all ${maxPlayers} seats are taken, you watch until one frees up.`,
    ],
  },
  {
    title: 'Winning',
    lines: [
      `Everyone is dealt ${handSize} cards, and ${pileSize} more go face down as the draw pile.`,
      'Anyone with no cards when a turn ends is out. Running out in the middle of a turn isn’t.',
      'The last player holding cards wins. Players who go out together at the end tie.',
    ],
  },
  {
    title: 'Your turn',
    lines: [
      'Draw a card if the pile has any, then play one card. Some cards let you play more.',
      `A turn lasts ${duration(turnMs)}. Your first turn of each game lasts ${duration(firstTurnMs)}.`,
      'If time runs out, a random card from your hand is played at a random player, and you’re marked away: your turns are played for you until you’re back.',
      'On a phone, tap a card to see it larger and tap it again to play it. With a mouse, point at a card to see it larger and click to play it.',
    ],
  },
  {
    title: 'Answering a card',
    lines: [
      `Every card played opens a ${duration(windowMs)} window. Anyone may cancel it with a Decoy Trap, and a player it hits may turn it back with a Counterattack.`,
      'A card in your hand that can answer rises and glows.',
    ],
  },
  {
    title: 'Picks',
    lines: [
      'Cards that take random cards from a hand have you pick face down: you see that player’s cards as backs, in the order they arranged them, and get the ones you pick.',
      `A pick from another player’s hand, face up or face down, or a pick of a rarity, takes ${duration(choiceMs)}.`,
      `Giving up a card from your own hand, for City Tax, gives you ${duration(ownChoiceMs)} to choose.`,
      'A pick that runs out is made at random.',
    ],
  },
  {
    title: 'Your hand and the discard pile',
    lines: [
      'Drag a card to arrange your hand, any time, even on someone else’s turn. On a phone, press and hold it first. New cards go to the right end.',
      'The order is also where your cards sit when someone picks from you face down, so you can bluff.',
      'Tap the discard pile to look through every card in it, newest first.',
    ],
  },
]
