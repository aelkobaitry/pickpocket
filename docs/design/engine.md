# Rules engine design (T-06 to T-10)

The engine is pure TypeScript in `src/game/`. It never reads the clock or `Math.random`: every call gets `now` (ms) and the state carries its own RNG state, so a game can be replayed from its seed and actions.

Card behaviour comes from `CARD_DEFS` in `cards.ts`. The engine switches on `effect.type` and reads every amount (`count`, `each`, `plays`) from the effect, never from the card's name, so changing a number or adding a card of an existing effect type needs no engine change.

## Starting a game

`newGame(seatIds, seed, now, config?)` deals with `dealGame`, picks the first seat with the RNG, and starts that seat's turn exactly as any later turn starts (it draws one card). The server makes the seed from 16 bytes of `crypto.getRandomValues`, so nobody can work out the deck from the cards they see.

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
  extraPlays: number // Lie Low, used when this seat's next turn starts; a second Lie Low doesn't stack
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

| Action                         | Allowed when                                                                                                             | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play {seat, cardId, target?}` | phase `play`, seat is the turn seat, card in hand                                                                        | Card moves to discard. Window opens: `{played, alibis: [], deadline: now + windowMs}`. It opens on every play, even when nobody holds an Alibi, so its timing gives nothing away.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `alibi {seat, cardId}`         | phase `window`, seat exists and is not out, card in its hand is a cancel card (`isCancelCard`)                           | Card moves to discard, appended to `alibis`, logged as `alibi` with the card (it lands face up), window deadline resets to `now + windowMs`. The seat that played the card may Alibi it too, and an Alibi can be answered with another. Refused with `seat-out` or `not-a-cancel-card` where those fail.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `choose {seat, cardIds}`       | phase `choice`, seat has an open choice, ids valid and the right count                                                   | Records the pick; once every choice still open belongs to an away seat (or none is left), those are filled at random and the effect finishes at once.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `setAway {seat, away}`         | any phase but `over` (`game-over`); the seat must exist (`unknown-seat`) and `away` must be a boolean (`unknown-action`) | Marks the seat. Setting the value it already has is a no-op that returns `ok` with the state unchanged. An out seat may be marked too; it has no effect on play. Marking away: if the phase is `play` and the seat is the turn seat, the deadline becomes `min(deadline, now + botDelayMs)`; if the phase is `choice`, the seat has a pick still open, and every pick still open now belongs to an away seat, those picks are filled at random and the effect finishes at once (the next phase opens at `now`). A seat with no open pick never hurries a choice. A window deadline is never touched. Coming back (`away: false`) never changes the current deadline; the seat gets full lengths from the next phase it opens. |

`advance(state, now)` loops while the phase deadline is `<= now`: a `play` deadline marks the turn seat away (it let a whole turn run out, so it plays fast from then on until the server marks it back) and plays a random card (any card in hand, Alibi included) at a random legal target, opening its window like any play; a `window` deadline resolves; a `choice` deadline fills every missing pick at random. When a deadline settles, the next one is counted from the deadline that passed, not from `now`, so a game that nobody looked at for a while replays the same way it would have live.

Every deadline is `openedAt + length`, where `openedAt` is the deadline that just passed when `advance` opens the phase, and `now` when an action opens it. A `play` phase for an away seat, and a `choice` phase where every chooser still to answer is away, use `botDelayMs` as the length, so away players act without waiting. The length is picked when the phase opens; only `setAway` changes a running deadline, as in its row above. A choice that still waits on someone who is here keeps its full `choiceMs`; the away seats' picks are filled at random when it ends, or as soon as everyone else has answered. Away seats never play Alibi in a window and never shorten a window: a window always runs its full `windowMs` so players who are here get their chance. The engine never plays an Alibi for an away seat; an action a seat sends itself is judged the same whether or not it is marked away, so the server marks a seat back with `setAway` when it hears from it. Two things mark a seat away: the engine, when that seat's `play` deadline passes (above), and the server, when its player has left the room. A heartbeat that goes quiet marks no one, and a `choice` or `window` deadline never marks anyone away. A second play in the turn that timed out (Lie Low) opens for an away seat, so it runs on `botDelayMs` as part of the same missed turn.

## Who moves time forward

Nothing runs on a timer on the server. Every request that touches the game (a view fetch, an action, or the tick endpoint) loads the state, calls `advance(state, now)`, and saves if anything changed. Each browser in the room calls the tick endpoint when the current deadline passes, so a turn moves on even if the player whose turn it is has left.

## Saving and concurrency

The state lives in `rooms.game` next to a `version` number; `docs/design/server.md` has the full request cycle. Every writer locks the room row first, so saves never race. A save bumps `version` with `where version = $read`, but under the lock that compare is only an assertion; if it ever fails, or the database reports a deadlock, the server reruns the request (up to 3 times). After a save the server broadcasts only the new version; browsers then fetch their own view. Because `advance` and every action are pure, running a request twice on the same state gives the same result.

## Targets

- `player` cards need a target that is another seat, not out and not shielded. A play with no target is refused while such a seat exists. If no seat qualifies, the card is played with no target and does nothing. A target is checked when the card is played; nothing between play and resolution can change who is shielded or out.
- `everyone-else` (Shakedown) applies to every other seat that is in, not shielded, and holding a card, decided at resolution.
- `self` cards need no target. A `card` (Alibi) played as the turn's card does nothing.

## Resolution

When a window closes, the card is cancelled if `alibis.length` is odd: it is logged as `cancelled`, stays in the discard pile, and its effect never runs (no cards move, no shield or extra plays, no choice opens). Then the steps in "After each card resolves" run as for any other card, and the card still uses up one of the turn's plays, so a seat that emptied its hand playing an Alibi goes out then, with everyone else who is empty. Otherwise its effect runs:

- `take-chosen` (Rummage): if the target holds `effect.count` or fewer, all of them move to the player with no choice; otherwise a choice for the player, `pickFrom` the target, count `effect.count`.
- `take-random` (Snatch): `min(effect.count, target hand)` random cards move to the player.
- `collect` (Shakedown): a giver holding `effect.each` or fewer gives them all at once with no choice; every other giver gets a choice for `effect.each` cards from their own hand, all at once. Picked cards move to the player. A shielded player can still play it and collect.
- `burn-chosen` (Torch): if the target holds `effect.count` or fewer, all are burned; otherwise a choice for the target to pick `effect.count` of their own cards. Burned cards go to discard.
- `shield`: player's `shielded = true`.
- `extra-plays`: player's `extraPlays = effect.plays`, not added to any extra plays already waiting.
- `cancel`: nothing.

A target with no cards when its card resolves gives nothing (it can play its last card as an Alibi during the window); it then goes out with everyone else who is empty.

A choice phase only opens when someone has something to pick; its deadline is `openedAt + choiceMs` (or `openedAt + botDelayMs` when every chooser is away). `choose` must name exactly `count` distinct ids from the hand that choice picks from. The effect finishes, and the next turn's `openedAt` is set, at the moment the last pick arrives, the moment only away choosers are left unanswered (after a `choose`, or when `setAway` marks an open chooser away), or at the deadline; missing picks are filled at random with the state's RNG. Givers with no choice move at play time, before any picks; picked cards move in seat order.

Moved cards are logged as `took` with the receiver, the giver and a count only. Burned cards are logged as `burned` with the cards, since they land face up.

## After each card resolves

1. Every seat still in with an empty hand goes out, together, as one `finishOrder` group.
2. If one seat is left, it wins and is not added to `finishOrder`. If none are left, the last group ties: they are both the last `finishOrder` group and the winners.
3. Otherwise, if the turn seat is still in and `playsLeft > 1`, it plays again with a new `openedAt + turnMs` deadline. Else the next seat clockwise that is in starts its turn: clear its shield, `playsLeft = 1 + extraPlays`, `extraPlays = 0`, draw one card if the pile has any.

The game always ends: once the pile is empty every resolved card lowers the number of cards in hands by at least one.

## Views (T-10)

`viewFor(state, seatId | null)` in `view.ts` is the only thing that leaves the server. `null` is a watcher: someone in the room who is not seated. It is pure and reads the state as given, so the server calls `advance(state, now)` first. A seat id that is not at the table throws, since passing one is a server bug; send `null` for anyone not seated.

```ts
interface PlayerView {
  you: string | null // the viewer's seat id, null for a watcher
  hand: Card[] | null // the viewer's own hand, face up; null for a watcher
  seats: { id; cardCount; out; shielded; away; extraPlays }[] // clockwise, same order as state.seats
  discard: Card[] // face up, top = last
  drawCount: number
  turn: { seat: string; playsLeft: number } // seat id, not index
  finishOrder: string[][]
  phase: PhaseView
  log: LogEntry[]
  config: { turnMs; windowMs; choiceMs; botDelayMs } // full lengths for drawing countdowns
}

type PhaseView =
  | { kind: 'play'; deadline }
  | { kind: 'window'; played: { seat; card; target? }; alibis: { seat; card }[]; deadline }
  | {
      kind: 'choice'
      played
      choices: { seat; count; answered }[]
      mine?: { count; from; cards }
      deadline
    }
  | { kind: 'over'; winners; tie }
```

- `extraPlays` is public: Lie Low is played face up and its resolution (or cancellation) is in the log, so anyone could work it out.
- A window shows the played card and every Alibi with its seat. All of them are already face up on the discard pile.
- A choice shows, for every chooser, only the seat, the count and whether they have answered. Picked card ids never appear, not even to the receiver of a Shakedown: picked cards stay in the giver's hand until the effect finishes, and the receiver sees them in their own hand only after that.
- `mine` is only in the viewer's own view, only while their pick is open. `from` is the seat whose hand they pick from and `cards` is exactly that hand: their own hand for a Shakedown giver or a Torch target, the target's hand for a Rummage chooser. Nobody else ever sees the target's cards. The target's cards are sent sorted by id, so their order says nothing about when or how they arrived.
- `botDelayMs` is in `config` as well as the three lengths a seat that is here uses, since an away seat's phases run on it.
- The view never includes `rng`, the draw pile's cards or order, or any other seat's cards, since any of these gives away hidden cards. Log entries are copied field by field; they name cards that were played or burned (those land face up on the discard pile) but never a card that moved between hands.
- Every object in a view is new, so a view is plain JSON and editing it can never change the state.
