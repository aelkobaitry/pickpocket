# Rules engine design (T-06 to T-10)

The engine is pure TypeScript in `src/game/`. It never reads the clock or `Math.random`: every call gets `now` (ms) and the state carries its own RNG state, so a game can be replayed from its seed and actions.

## State

```ts
interface GameState {
  config: GameConfig // handSize 7, pilePerPlayer 6, turnMs 60_000, windowMs 7_000, choiceMs 15_000, botDelayMs 1_500
  seats: Seat[] // clockwise order, fixed for the game
  drawPile: Card[] // top = index 0
  discard: Card[] // top = last
  turn: { seat: number; playsLeft: number } // index into seats
  phase: Phase
  rng: RngState
  log: LogEntry[] // public facts only (see Views)
  finishOrder: string[][] // groups of seat ids that went out together, earliest first
}

interface Seat {
  id: string
  hand: Card[]
  out: boolean
  shielded: boolean // Watchdog, cleared when this seat's turn starts
  extraPlays: number // Lie Low, used when this seat's next turn starts; never above 1
  away: boolean
}

type Phase =
  | { kind: 'play'; deadline: number }
  | { kind: 'window'; played: Played; alibis: Played[]; deadline: number }
  | { kind: 'choice'; played: Played; choices: Choice[]; deadline: number }
  | { kind: 'over'; winners: string[]; tie: boolean }

interface Played {
  seat: string
  card: Card
  target?: string
}
interface Choice {
  seat: string
  pickFrom: 'own-hand' | { seat: string }
  count: number
  picked?: string[]
}
```

## Actions

`applyAction(state, action, now)` returns `{ ok: true, state }` or `{ ok: false, error }` and never mutates its input. Before applying, it settles every deadline that has passed (`advance(state, now)`), so a late action is judged against the real current phase.

| Action                         | Allowed when                                                           | Effect                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `play {seat, cardId, target?}` | phase `play`, seat is the turn seat, card in hand                      | Card moves to discard. Window opens: `deadline = now + windowMs`.                                          |
| `alibi {seat, cardId}`         | phase `window`, seat not out, card is a cancel card in hand            | Card moves to discard, appended to `alibis`, window deadline resets to `now + windowMs`.                   |
| `choose {seat, cardIds}`       | phase `choice`, seat has an open choice, ids valid and the right count | Records the pick; when every choice is answered the effect finishes at once.                               |
| `setAway {seat, away}`         | any phase but `over`                                                   | Marks the seat; if it now owes the current action, its deadline becomes `min(deadline, now + botDelayMs)`. |

`advance(state, now)` loops while the phase deadline is `<= now`: a `play` deadline plays a random card at a random legal target; a `window` deadline resolves; a `choice` deadline fills every missing pick at random. An away seat's deadline is set to `now + botDelayMs` when the phase opens, so away players act on their own without waiting 60 seconds.

## Targets

- `player` cards need a target that is another seat, not out and not shielded. If no seat qualifies, the card is played with no target and does nothing. A target is checked when the card is played; nothing between play and resolution can change who is shielded or out.
- `everyone-else` (Shakedown) applies to every other seat that is in, not shielded, and holding a card, decided at resolution.
- `self` cards need no target. A `card` (Alibi) played as the turn's card does nothing.

## Resolution

When a window closes, the card is cancelled if `alibis.length` is odd. Otherwise its effect runs:

- `take-chosen` (Rummage): choice for the player, `pickFrom` the target, count `min(1, target hand)`.
- `take-random` (Snatch): `min(2, target hand)` random cards move to the player.
- `collect` (Shakedown): one choice per giver, each from their own hand, all at once. Picked cards move to the player.
- `burn-chosen` (Torch): if the target holds 3 or fewer, all are burned; otherwise a choice for the target. Burned cards go to discard.
- `shield`: player's `shielded = true`.
- `extra-plays`: player's `extraPlays = 1`.
- `cancel`: nothing.

A choice phase only opens when someone has something to pick; its deadline is `now + choiceMs` (or the bot delay when every chooser is away).

## After each card resolves

1. Every seat still in with an empty hand goes out, together, as one `finishOrder` group.
2. If one seat is left, it wins. If none are left, the last group ties.
3. Otherwise, if the turn seat is still in and `playsLeft > 1`, it plays again (fresh `turnMs`). Else the next seat clockwise that is in starts its turn: clear its shield, `playsLeft = 1 + extraPlays`, `extraPlays = 0`, draw one card if the pile has any.

The game always ends: once the pile is empty every resolved card lowers the number of cards in hands by at least one.

## Views (T-10)

`viewFor(state, seatId | null)` is the only thing that leaves the server. It holds the seat's own hand, every other seat's card count, the discard pile (face up), the pile count, the phase without hidden card ids (a Rummage chooser also gets the target's hand), and the public log. Log entries name cards that were played or burned (those land face up on the discard pile), but never a card that moved between hands.
