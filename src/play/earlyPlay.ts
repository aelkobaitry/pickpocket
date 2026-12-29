import type { PlayerView } from '../game/index.js'
import type { ClientAction } from '../live/index.js'
import { UNCONFIRMED_AT } from '../motion/index.ts'

export type PlayRequest = Extract<ClientAction, { type: 'play' }>

// Your table as it will be once the server takes this play: the card on the discard pile, where every
// play goes first. What the card does stays for the server to say.
export function withEarlyPlay(game: PlayerView, action: PlayRequest): PlayerView {
  const { you, hand } = game
  const card = hand?.find((c) => c.id === action.cardId)
  const partner = hand?.find((c) => c.id === action.with)
  if (!you || !hand || !card || (action.with && !partner)) return game
  const gone = partner ? [card, partner] : [card]
  return {
    ...game,
    hand: hand.filter((c) => !gone.includes(c)),
    seats: game.seats.map((seat) =>
      seat.id === you ? { ...seat, cardCount: seat.cardCount - gone.length } : seat,
    ),
    discard: [...gone, ...game.discard],
    log: [
      ...game.log,
      {
        at: UNCONFIRMED_AT,
        type: 'play',
        seat: you,
        card,
        ...(action.target === undefined ? {} : { target: action.target }),
        ...(action.secondTarget === undefined ? {} : { secondTarget: action.secondTarget }),
        ...(partner ? { with: partner } : {}),
      },
    ],
  }
}
