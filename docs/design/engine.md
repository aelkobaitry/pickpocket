# Rules engine design (T-06 to T-10, cards from T-29)

The engine is pure TypeScript in `src/game/`. It never reads the clock or `Math.random`: every call gets `now` (ms) and the state carries its own RNG state, so a game can be replayed from its seed and actions.

Card behaviour comes from `CARD_DEFS` in `cards.ts`. Each card has a `kind` (its id), a name, its text, a `rarity` (`common`, `rare` or `legendary`), a `targeting` and an `effect`. The engine switches on `effect.type` and reads every amount (`count`, `each`, `floor`, `mayPlay`) from the definition, never from the card's name, so changing a number or adding a card of an existing effect type needs no engine change.

## The card pool (T-29)

Which cards are in the deck, and how many copies of each, comes from `config/deck.json`, not from the code:

```json
{ "cards": { "pickpocket": 4, "burgle": 4, "raise-dead": 2 } }
```

`parseDeck(value)` in `deck.ts` checks it and throws a `DeckError` with a sentence a person can act on: the file must be an object with a `cards` object; every key must be a card kind in `CARD_DEFS` (the error lists the known ones); every count a whole number from 0 to 20 (0 leaves the card out); and at least one card in all. `dealGame` also throws a `DeckError` when the deck can't deal `handSize` cards to every seat. The server reads the file once per deployment, but checks it on every start, and refuses the start with that sentence (see `docs/design/server.md`). A unit test checks the committed file for every player count, so a bad edit fails CI before it can merge.

## Starting a game

`newGame(seatIds, seed, now, deck, config?)` deals with `dealGame`, picks the first seat with the RNG, and starts that seat's turn exactly as any later turn starts (it draws one card). The server makes the seed from 16 bytes of `crypto.getRandomValues`, so nobody can work out the deck from the cards they see.

`dealGame` puts every copy the deck lists into one list, shuffles it, deals `handSize` (7) to each seat, then puts up to `pileSize` (12) of the rest in the draw pile. Anything after that is set aside: it is not stored in the state and never comes into play. A deck smaller than `players × 7 + 12` still deals; the pile just gets what is left. 3 to 6 players (`minPlayers`, `maxPlayers`).

## State

```ts
interface GameState {
  rules: 2 // RULES; a stored game without it, or holding a card kind CARD_DEFS lacks, is from older rules
  config: GameConfig // handSize 7, pileSize 12, 3 to 6 players, turnMs 60_000, windowMs 7_000, choiceMs 15_000, botDelayMs 1_500
  seats: Seat[] // clockwise order, fixed for the game
  drawPile: Card[] // top = index 0
  discard: Card[] // top = last
  turn: { seat: number; playsLeft: number; bonusPlays: number } // index into seats
  phase: Phase
  rng: RngState
  log: LogEntry[] // see Views for what each viewer gets
  finishOrder: string[][] // groups of seat ids that went out together, earliest first
}

interface Seat {
  id: string
  hand: Card[]
  out: boolean
  shielded: boolean // Giant Shield, cleared when this seat's turn starts
  away: boolean
}

type Phase =
  | { kind: 'play'; deadline: number; optional?: true }
  | { kind: 'window'; played: Played; alibis: Played[]; deadline: number }
  | { kind: 'choice'; played: Played; choices: Choice[]; deadline: number }
  | { kind: 'over'; winners: string[]; tie: boolean }

interface Played {
  seat: string
  card: Card
  target?: string
}
type Choice =
  | {
      kind: 'cards'
      seat: string
      pickFrom: 'own-hand' | { seat: string }
      count: number
      picked?: string[]
    }
  | { kind: 'rarity'; seat: string; picked?: Rarity }
```

The cancel card is Decoy Trap; the engine still calls its window entries `alibis` and its action `alibi`, after the first cancel card, since nothing a player sees shows those names.

## Actions

`applyAction(state, action, now)` returns `{ ok: true, state }` or `{ ok: false, error }` and never mutates its input. Before applying, it settles every deadline that has passed (`advance(state, now)`), so a late action is judged against the real current phase.

| Action                         | Allowed when                                                                                                             | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play {seat, cardId, target?}` | phase `play` (required or optional), seat is the turn seat, card in hand                                                 | Card moves to discard. Window opens: `{played, alibis: [], deadline: now + windowMs}`. It opens on every play, even when nobody holds a Decoy Trap, so its timing gives nothing away.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `endTurn {seat}`               | phase `play` with `optional`, seat is the turn seat (`must-play` on a required play)                                     | Logged as `pass`; the turn ends (see Turn end).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `alibi {seat, cardId}`         | phase `window`, seat exists and is not out, card in its hand is a cancel card (`isCancelCard`)                           | Card moves to discard, appended to `alibis`, logged as `alibi` with the card (it lands face up), window deadline resets to `now + windowMs`. The seat that played the card may cancel it too, and a Decoy Trap can be answered with another. Refused with `seat-out` or `not-a-cancel-card` where those fail.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `choose {seat, cardIds}`       | phase `choice`, seat has an open `cards` choice, ids valid and the right count                                           | Records the pick; once every choice still open belongs to an away seat (or none is left), those are filled at random and the effect finishes at once.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pickRarity {seat, rarity}`    | phase `choice`, seat has an open `rarity` choice (`not-your-choice`), rarity is one of the three (`bad-rarity`)          | Same as `choose`, for a rarity.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `setAway {seat, away}`         | any phase but `over` (`game-over`); the seat must exist (`unknown-seat`) and `away` must be a boolean (`unknown-action`) | Marks the seat. Setting the value it already has is a no-op that returns `ok` with the state unchanged. An out seat may be marked too; it has no effect on play. Marking away: if the phase is `play` and the seat is the turn seat, the deadline becomes `min(deadline, now + botDelayMs)`; if the phase is `choice`, the seat has a pick still open, and every pick still open now belongs to an away seat, those picks are filled at random and the effect finishes at once (the next phase opens at `now`). A seat with no open pick never hurries a choice. A window deadline is never touched. Coming back (`away: false`) never changes the current deadline; the seat gets full lengths from the next phase it opens. |

`advance(state, now)` loops while the phase deadline is `<= now`: a required `play` deadline marks the turn seat away (it let a whole turn run out, so it plays fast from then on until the server marks it back) and plays a random card (any card in hand, Decoy Trap included) at a random legal target, opening its window like any play; an optional `play` deadline ends the turn, logged as `pass` with `auto`, plays nothing and marks nobody away; a `window` deadline resolves; a `choice` deadline fills every missing pick (cards or rarity) at random. When a deadline settles, the next one is counted from the deadline that passed, not from `now`, so a game that nobody looked at for a while replays the same way it would have live.

Every deadline is `openedAt + length`, where `openedAt` is the deadline that just passed when `advance` opens the phase, and `now` when an action opens it. A `play` phase for an away seat, and a `choice` phase where every chooser still to answer is away, use `botDelayMs` as the length, so away players act without waiting; an away seat's optional play therefore ends its turn after the bot delay. The length is picked when the phase opens; only `setAway` changes a running deadline, as in its row above. A choice that still waits on someone who is here keeps its full `choiceMs`; the away seats' picks are filled at random when it ends, or as soon as everyone else has answered. Away seats never play a Decoy Trap in a window and never shorten a window: a window always runs its full `windowMs` so players who are here get their chance. The engine never plays a Decoy Trap for an away seat; an action a seat sends itself is judged the same whether or not it is marked away, so the server marks a seat back with `setAway` when it hears from it. Two things mark a seat away: the engine, when that seat's required `play` deadline passes (above), and the server, when its player has left the room. A heartbeat that goes quiet marks no one, and a `choice`, `window` or optional `play` deadline never marks anyone away. A later play in the turn that timed out opens for an away seat, so it runs on `botDelayMs` as part of the same missed turn.

## Who moves time forward

Nothing runs on a timer on the server. Every request that touches the game (a view fetch, an action, or the tick endpoint) loads the state, calls `advance(state, now)`, and saves if anything changed. Each browser in the room calls the tick endpoint when the current deadline passes, so a turn moves on even if the player whose turn it is has left.

## Saving and concurrency

The state lives in `rooms.game` next to a `version` number; `docs/design/server.md` has the full request cycle. Every writer locks the room row first, so saves never race. A save bumps `version` with `where version = $read`, but under the lock that compare is only an assertion; if it ever fails, or the database reports a deadlock, the server reruns the request (up to 3 times). After a save the server broadcasts only the new version; browsers then fetch their own view. Because `advance` and every action are pure, running a request twice on the same state gives the same result.

`isCurrentGame(value)` is false for a stored game from older rules (no `rules: 2`, or a card kind `CARD_DEFS` doesn't know). The server clears such a game before it does anything else, as if it had been abandoned, so a deploy that changes the cards never crashes on the game it finds.

## Targets

- `player` cards need a target that is another seat, not out and not shielded. A seat with no cards that is not yet out can be targeted. A play with no target is refused while such a seat exists. If no seat qualifies, the card is played with no target and its effect on a target does nothing (Adrenaline Rush still gives its extra play). A target is checked when the card is played; nothing between play and resolution can change who is shielded or out.
- `everyone-else` (City Tax, Corpse Explosion) applies to every other seat that is in and not shielded, decided at resolution.
- `self` cards need no target. A `card` (Decoy Trap) played as the turn's card does nothing.

Giant Shield makes its player immune to every other player's card until their next turn starts: they can't be targeted, City Tax skips them and Corpse Explosion skips them. A shielded player's own cards still work.

## Resolution

When a window closes, the card is cancelled if `alibis.length` is odd: it is logged as `cancelled`, stays in the discard pile, and its effect never runs (no cards move, no shield, no extra play, no choice opens). The card still uses up the play, and the turn goes on as after any card. Otherwise its effect runs, with `player` the seat that played it and `target` its target:

| Card (kind)                           | Effect                              | What happens                                                                                                                                                                                                                                                  |
| ------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pickpocket (`pickpocket`)             | `take-chosen`, count 1              | If the target holds `count` or fewer, all of them move with no choice; otherwise a `cards` choice for the player, picking from the target's hand.                                                                                                             |
| Burgle (`burgle`)                     | `take-random`, count 2              | `min(count, target hand)` random cards move to the player.                                                                                                                                                                                                    |
| Burn (`burn`)                         | `discard-random`, count 3           | `min(count, target hand)` random cards go to the discard pile.                                                                                                                                                                                                |
| City Tax (`city-tax`)                 | `collect`, each 1                   | Every other seat that is in, not shielded and holding a card gives one: a giver holding `each` or fewer gives them all at once, the rest each get a `cards` choice from their own hand, all at once. A shielded player can still play it.                     |
| Scavenge (`scavenge`)                 | `draw-discard`, count 2             | The card is already in the discard pile. The pile is shuffled and the player draws `min(count, pile)` from it; the rest stays face up in its new order.                                                                                                       |
| Decoy Trap (`decoy-trap`)             | `cancel`                            | Nothing, as a turn card. Its use is the window.                                                                                                                                                                                                               |
| Giant Shield (`giant-shield`)         | `shield`                            | The player is shielded until their next turn starts.                                                                                                                                                                                                          |
| Adrenaline Rush (`adrenaline-rush`)   | `take-random`, count 1; `mayPlay` 1 | Steals as Burgle does, then `turn.bonusPlays` grows by `mayPlay`, even with no target.                                                                                                                                                                        |
| Looting Spree (`looting-spree`)       | `loot`, count 1                     | With a target holding cards, a `rarity` choice for the player opens. Once picked, steal `count` random cards; if a stolen card's rarity is the one picked and the target still holds cards, steal again, and so on.                                           |
| Rough 'Em Up (`rough-em-up`)          | `rough-up`, discard 2, steal 1      | `min(discard, target hand)` random cards go to the discard pile; then, if the target holds more cards than the player, `steal` random cards move to the player.                                                                                               |
| Purify (`purify`)                     | `discard-random`, count 4, floor 3  | `max(0, min(count, hand − floor))` random cards go to the discard pile, so it never takes the target below 3.                                                                                                                                                 |
| Corpse Explosion (`corpse-explosion`) | `explode`, each 1                   | `each` random cards from every other seat that is in, not shielded and holding a card go to the discard pile. If that left any of them with no cards, it happens again, and so on. Each repeat needs a seat newly at 0, so it ends within one round per seat. |
| Raise Dead (`raise-dead`)             | `draw-discard`, count 6, dropHand   | The player's whole hand goes face up to the discard pile (the card itself is already there), then as Scavenge with 6.                                                                                                                                         |

Moved cards are logged as `took` with the receiver, the giver, a count and the cards; Looting Spree logs one `took` for all it stole. Cards drawn from the discard pile are logged as `drew` with the count and the cards. Discarded cards are logged as `burned` with the seat and the cards, since they land face up. Which of these a viewer sees is under Views.

A choice phase only opens when someone has something to pick; its deadline is `openedAt + choiceMs` (or `openedAt + botDelayMs` when every chooser is away). `choose` must name exactly `count` distinct ids from the hand that choice picks from. The effect finishes, and the next phase's `openedAt` is set, at the moment the last pick arrives, the moment only away choosers are left unanswered (after a pick, or when `setAway` marks an open chooser away), or at the deadline; missing picks are filled at random with the state's RNG. Givers with no choice move at play time, before any picks; picked cards move in seat order.

The legendaries still to come (T-31) fit this shape: Dual Wield resolves one `Played` twice, Counterattack resolves it with player and target swapped, Tactical Planning and Apprehend change who `startTurn` picks next, and No Retreat sets `playsLeft` and skips the draw at `startTurn`.

## After each card resolves

The turn goes on if the turn seat still holds a card: with `playsLeft > 1` it plays again (required) with a new deadline; else with `bonusPlays > 0` it gets an optional play (`optional: true`, `bonusPlays` drops by one), which it may use or end with `endTurn`. Otherwise the turn ends.

Nobody goes out in the middle of a turn: a seat at 0 cards stays in, can still be targeted, and can get cards back before the turn ends.

## Turn end

1. Every seat still in with an empty hand goes out, together, as one `finishOrder` group.
2. If one seat is left, it wins and is not added to `finishOrder`. If none are left, the last group ties: they are both the last `finishOrder` group and the winners.
3. Otherwise the next seat clockwise that is in starts its turn: clear its shield, `playsLeft = 1`, `bonusPlays = 0`, draw one card if the pile has any.

Scavenge and Raise Dead bring cards back from the discard pile, so a game no longer has a fixed length once the pile is empty; it ends when hands run dry at a turn end.

## Views (T-10)

`viewFor(state, seatId | null)` in `view.ts` is the only thing that leaves the server. `null` is a watcher: someone in the room who is not seated. It is pure and reads the state as given, so the server calls `advance(state, now)` first. A seat id that is not at the table throws, since passing one is a server bug; send `null` for anyone not seated.

```ts
interface PlayerView {
  you: string | null // the viewer's seat id, null for a watcher
  hand: Card[] | null // the viewer's own hand, face up; null for a watcher
  seats: { id; cardCount; out; shielded; away }[] // clockwise, same order as state.seats
  discardTop: Card | null
  discardCount: number
  drawCount: number
  turn: { seat: string; playsLeft: number } // seat id, not index
  finishOrder: string[][]
  phase: PhaseView
  log: LogEntry[]
  config: { turnMs; windowMs; choiceMs; botDelayMs } // full lengths for drawing countdowns
}

type PhaseView =
  | { kind: 'play'; deadline; optional?: true }
  | { kind: 'window'; played: { seat; card; target? }; alibis: { seat; card }[]; deadline }
  | {
      kind: 'choice'
      played
      choices: { seat; kind: 'cards' | 'rarity'; count; answered }[]
      mine?: { kind: 'cards'; count; from; cards } | { kind: 'rarity'; from; options }
      deadline
    }
  | { kind: 'over'; winners; tie }
```

- Only the top of the discard pile and its size are sent. Every card in it landed face up, but Scavenge and Raise Dead draw from it at random, and the whole pile before and after a draw would show which cards were drawn.
- A window shows the played card and every Decoy Trap with its seat. All of them are already face up on the discard pile.
- A choice shows, for every chooser, only the seat, the kind, the count and whether they have answered. Picked card ids and the picked rarity never appear, not even to the receiver of a City Tax: picked cards stay in the giver's hand until the effect finishes, and the receiver sees them in their own hand only after that. Nobody but the Looting Spree player learns the rarity, so nobody else can tell which stolen cards matched it.
- `mine` is only in the viewer's own view, only while their pick is open. For `cards`, `from` is the seat whose hand they pick from and `cards` is exactly that hand: their own hand for a City Tax giver, the target's hand for a Pickpocket chooser. Nobody else ever sees the target's cards. The target's cards are sent sorted by id, so their order says nothing about when or how they arrived. For `rarity`, `from` is the target and `options` the three rarities.
- `botDelayMs` is in `config` as well as the three lengths a seat that is here uses, since an away seat's phases run on it.
- The view never includes `rng`, the draw pile's cards or order, the discard pile below its top, or any other seat's cards, since any of these gives away hidden cards. Log entries are copied field by field; `play`, `alibi`, `cancelled` and `burned` name their cards, which landed face up. The cards of a `took` or a `drew` are sent only to the seat that got them; everyone else gets the count.
- Every object in a view is new, so a view is plain JSON and editing it can never change the state.
