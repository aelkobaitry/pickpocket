# Rules engine design (T-06 to T-10, cards from T-29, legendaries from T-31, rule follow-ups from T-42, deprecated cards from T-30, first-turn length and Tactical Planning from T-50 and T-54, arranging a hand from T-47, face-down picks from T-48, Looting Spree one pull at a time from T-53, Corpse Explosion rounds from T-46)

The engine is pure TypeScript in `src/game/`. It never reads the clock or `Math.random`: every call gets `now` (ms) and the state carries its own RNG state, so a game can be replayed from its seed and actions.

Card behaviour comes from `CARD_DEFS` in `cards.ts`. Each card has a `kind` (its id), a name, its text, a `rarity` (`common`, `rare` or `legendary`), a `targeting` and an `effect`. The engine switches on `effect.type` and reads every amount (`count`, `each`, `floor`, `bigHand`, `draw`, `plays`, `mayPlay`) and the optional `secondTarget` from the definition, never from the card's name, so changing a number or adding a card of an existing effect type needs no engine change.

## The card pool (T-29)

Which cards are in the deck, and how many copies of each, comes from the `deck_cards` table (see `docs/design/server.md`), not from the code. `config/deck.json` holds its starting values and is the fallback when the table is missing or empty, in the same shape `parseDeck` checks:

```json
{ "cards": { "pickpocket": 4, "burgle": 4, "raise-dead": 2 } }
```

The six deprecated cards (T-30) are defined like any other but start switched off: `deck_cards` has their rows with `enabled` false and `config/deck.json` lists them at 0, so they are dealt only once the owner switches them on. Tests deal them by passing a deck that holds them.

`parseDeck(value)` in `deck.ts` checks it and throws a `DeckError` with a sentence a person can act on: the file must be an object with a `cards` object; every key must be a card kind in `CARD_DEFS` (the error lists the known ones); every count a whole number from 0 to 20 (0 leaves the card out); and at least one card in all. `dealGame` also throws a `DeckError` when the deck can't deal `handSize` cards to every seat. The server reads the file once per deployment, but checks it on every start, and refuses the start with that sentence (see `docs/design/server.md`). A unit test checks the committed file for every player count, so a bad edit fails CI before it can merge.

## Starting a game

`newGame(seatIds, seed, now, deck, config?)` deals with `dealGame`, picks the first seat with the RNG, and starts that seat's turn exactly as any later turn starts (it draws one card). The server makes the seed from 16 bytes of `crypto.getRandomValues`, so nobody can work out the deck from the cards they see.

`dealGame` puts every copy the deck lists into one list, shuffles it, deals `handSize` (7) to each seat, then puts up to `pileSize` (12) of the rest in the draw pile. Anything after that is set aside: it is not stored in the state and never comes into play. A deck smaller than `players × 7 + 12` still deals; the pile just gets what is left. 2 to 6 players (`minPlayers`, `maxPlayers`). Every game deals again from the whole deck list, so cards set aside in one game are back for the next.

Full art (T-32): a card definition's optional `fullArt` says how many copies get the full-art picture (Giant Shield 2, Adrenaline Rush 1, Dual Wield 1). The first `fullArt` copies the deck lists, or all of them if it lists fewer, get `art: 'full'` before the shuffle, so they land as randomly as any card. No rule reads it; it only picks the picture. A stored game from before T-32 has no `art` on its cards and still plays, showing no full-art copies, so `RULES` stayed 3.

## State

```ts
interface GameState {
  rules: 6 // RULES; a stored game without it, or holding a card kind CARD_DEFS lacks, is from older rules
  config: GameConfig // handSize 7, pileSize 12, 2 to 6 players, turnMs 60_000, firstTurnMs 120_000, windowMs 7_000, choiceMs 15_000, faceUpChoiceMs 60_000, ownChoiceMs 60_000, botDelayMs 1_500, kittyMs 10_000
  seats: Seat[] // clockwise order, fixed for the game
  drawPile: Card[] // top = index 0
  discard: Card[] // top = last
  turn: { seat: number; bonusPlays: number } // index into seats; optional plays still to come after the one now due
  phase: Phase
  rng: RngState
  log: LogEntry[] // see Views for what each viewer gets
  finishOrder: string[][] // groups of seat ids that went out together, earliest first
}

interface Card {
  id: string
  kind: string
  art?: 'full' // a full-art copy; only the picture differs
}

interface Seat {
  id: string
  hand: Card[]
  out: boolean
  shielded: boolean // Giant Shield, cleared when this seat's turn starts or is skipped
  inFront: Card[] // face up in front of the seat: its Giant Shield while it protects them
  away: boolean
  kitty?: true // a bot the host added; see Kitties
  skipNext: boolean // Apprehend: the next turn this seat would start is skipped
  extraTurns: number // turns to take right after this one
  plannedTurns: number // Tactical Planning: moved into extraTurns when this seat's next turn in rotation starts or is skipped
  firstTurnOver: boolean // set when this seat's first turn ends; a skipped turn doesn't count
  noDraw: boolean // No Retreat: no draws from either pile for the rest of the game
  turnPlays: number // plays each turn allows: 1, or No Retreat's `plays`; only the first is required
}

type Phase =
  // each but `over` also has kittyAt?: number, when its kitties move (see Kitties)
  | { kind: 'play'; deadline: number; optional?: true }
  | { kind: 'window'; played: Played; alibis: Played[]; deadline: number }
  | {
      kind: 'choice'
      played: Played
      strike: Strike // who the effect is for and who it hits, after any Counterattack
      repeats: number // strikes still to come after this one (Dual Wield)
      choices: Choice[]
      step?: Step // what the effect does once these picks are in; left out when they end it
      deadline: number
    }
  | { kind: 'over'; winners: string[]; tie: boolean }

interface Played {
  seat: string
  card: Card // the card whose effect runs
  target?: string
  secondTarget?: string // Full Combo's player to discard from
  with?: Card // a Dual Wield played with it
}
interface Strike {
  player: string // the seat the effect works for
  target?: string
  secondTarget?: string // dropped once turned
  turned: boolean // a Counterattack turned the card back
}
type Choice =
  | {
      kind: 'cards'
      seat: string
      pickFrom: 'own-hand' | { seat: string }
      count: number
      picked?: string[]
      discard?: true // Recycle: the picked cards go to the discard pile, not to the player
    }
  | { kind: 'rarity'; seat: string; picked?: Rarity }
  | {
      kind: 'blind' // a face-down pick from another seat's hand (T-48)
      seat: string // the picker: the strike's player
      from: string
      count: number
      picked?: string[] // card ids, fixed when the pick arrives (or at once when it must take them all)
      discard?: true // the picked cards go to the discard pile, not to the player
    }
type Step =
  | { kind: 'skip' } // Apprehend: mark the target's skip
  | { kind: 'steal' } // Rough 'Em Up: steal if the target still holds more than the player
  | { kind: 'pull'; again?: true } // Looting Spree: a rarity is in, pull a card; again after a match
  | { kind: 'match'; rarity: Rarity } // Looting Spree: a card is in, ask again if it matched
  | { kind: 'explode'; round: number } // Corpse Explosion: a round is in, go off again if it emptied a hand
  | { kind: 'chain' } // Rapid Strikes, Wildfire: pick again on copies
  | { kind: 'combo-discard' } // Full Combo: the take is in, now the discard
  | { kind: 'draw' } // Full Combo, Recycle: draw from the discard pile
```

The cancel card is Decoy Trap; the engine still calls its window entries `alibis` and its action `alibi`, after the first cancel card, since nothing a player sees shows those names. Since T-31 a window entry can also be a Counterattack (see Windows).

## Actions

`applyAction(state, action, now)` returns `{ ok: true, state }` or `{ ok: false, error }` and never mutates its input. Before applying, it settles every deadline that has passed (`advance(state, now)`), so a late action is judged against the real current phase.

| Action                                               | Allowed when                                                                                                                                                                                                                                                                                               | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play {seat, cardId, target?, secondTarget?, with?}` | phase `play` (required or optional), seat is the turn seat, card in hand                                                                                                                                                                                                                                   | Card moves to discard. Window opens: `{played, alibis: [], deadline: now + windowMs}`. It opens on every play, even when nobody holds a Decoy Trap, so its timing gives nothing away. `with` names a Dual Wield from the same hand (`not-a-double-card` if it is not one, `duplicate-card` if it is `cardId`, `card-not-in-hand`, `bad-partner` if `cardId` is a Decoy Trap, a Counterattack or a Dual Wield); both cards go to the discard pile, the Dual Wield first, and they are one play with one window. Targets are checked against `cardId`'s card. `secondTarget` is only for a card whose definition has `secondTarget` (Full Combo; `no-target-allowed` on any other card): it is checked like `target` and may name the same seat. |
| `endTurn {seat}`                                     | phase `play` with `optional`, seat is the turn seat (`must-play` on a required play)                                                                                                                                                                                                                       | Logged as `pass`; the turn ends (see Turn end).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `alibi {seat, cardId}`                               | phase `window`, seat exists and is not out, card in its hand is a cancel card (`isCancelCard`)                                                                                                                                                                                                             | Card moves to discard, appended to `alibis`, logged as `alibi` with the card (it lands face up), window deadline resets to `now + windowMs`. It cancels the window entry just before it (see Windows). The seat that played the card may cancel it too, and a Decoy Trap can be answered with another. Refused with `seat-out` or `not-a-cancel-card` where those fail.                                                                                                                                                                                                                                                                                                                                                                        |
| `counter {seat, cardId}`                             | phase `window`, seat exists and is not out, card in its hand is a Counterattack (`not-a-counter-card`), and the card as the window stands now hits this seat (`not-targeted`, see Windows)                                                                                                                 | Card moves to discard, appended to `alibis`, logged as `counter` with the card, window deadline resets to `now + windowMs`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `choose {seat, cardIds}`                             | phase `choice`, seat has an open `cards` choice, ids valid and the right count                                                                                                                                                                                                                             | Records the pick; once every choice still open belongs to an away seat (or none is left), those are filled at random and the effect finishes at once.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `choose {seat, spots}`                               | phase `choice`, seat has open `blind` choices (`not-your-choice`; `cardIds` never answers one), `spots` holds one array per open `blind` choice of the seat, in phase order, each of exactly `count` (`wrong-count`) distinct (`duplicate-card`) whole numbers from 0 to that hand's size − 1 (`bad-spot`) | Each place is read as the card at that place in the `from` seat's hand as it is arranged now; those ids are recorded, so arranging the hand later changes nothing. Then as `choose` with `cardIds`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `pickRarity {seat, rarity}`                          | phase `choice`, seat has an open `rarity` choice (`not-your-choice`), rarity is one of the three (`bad-rarity`)                                                                                                                                                                                            | Same as `choose`, for a rarity.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `setAway {seat, away}`                               | any phase but `over` (`game-over`); the seat must exist (`unknown-seat`) and `away` must be a boolean (`unknown-action`)                                                                                                                                                                                   | Marks the seat. Setting the value it already has is a no-op that returns `ok` with the state unchanged. An out seat may be marked too; it has no effect on play. Marking away: if the phase is `play` and the seat is the turn seat, the deadline becomes `min(deadline, now + botDelayMs)`; if the phase is `choice`, the seat has a pick still open, and every pick still open now belongs to an away seat, those picks are filled at random and the effect finishes at once (the next phase opens at `now`). A seat with no open pick never hurries a choice. A window deadline is never touched. Coming back (`away: false`) never changes the current deadline; the seat gets full lengths from the next phase it opens.                  |
| `arrange {seat, order}`                              | any phase but `over` (`game-over`), seat exists (`unknown-seat`) and is not out (`seat-out`), `order` is an array of distinct string ids (`bad-order`: not an array, a repeated id or a non-string)                                                                                                        | The seat's hand takes that order, merged with the hand it has now: ids it no longer holds are ignored, and cards it holds that `order` leaves out (drawn, taken or given since the player sent it) keep their current order at the right end, so a race with a draw or a play never throws the arrangement away. Nothing else changes: no log entry, no deadline, no other seat, no RNG. Any seat may send it at any time, during another seat's turn, a window or a choice included. The order it already has returns `ok` with the state unchanged.                                                                                                                                                                                          |

**Hand order (T-47).** A seat's `hand` is in the order its player arranged it, and the engine never sorts a hand. Every card that joins a hand is appended at its right end: the turn's draw, a steal, a City Tax gift, a Pickpocket pick, Looting Spree, Scavenge and Raise Dead draws, and Switcheroo, which appends the other hand in id order (see Views). A card that leaves a hand leaves the rest in their order. `RULES` stayed 5: the stored shape is unchanged.

`advance(state, now)` loops while the phase deadline is `<= now`: a required `play` deadline marks the turn seat away (it let a whole turn run out, so it plays fast from then on until the server marks it back) and plays a random card (any card in hand, Decoy Trap included) at a random legal target, opening its window like any play; an optional `play` deadline ends the turn, logged as `pass` with `auto`, plays nothing and marks nobody away; a `window` deadline resolves; a `choice` deadline marks away every seat whose pick from its own hand is still open (see below), then fills every missing pick (cards, face-down places or rarity) at random. When a deadline settles, the next one is counted from the deadline that passed, not from `now`, so a game that nobody looked at for a while replays the same way it would have live.

Every deadline is `openedAt + length`, where `openedAt` is the deadline that just passed when `advance` opens the phase, and `now` when an action opens it. A `play` phase for an away seat, and a `choice` phase where every chooser still to answer is away, use `botDelayMs` as the length, so away players act without waiting; an away seat's optional play therefore ends its turn after the bot delay. The length is picked when the phase opens; only `setAway` changes a running deadline, as in its row above. A choice that still waits on someone who is here keeps its full length: `ownChoiceMs` (1 minute) when any of its picks is from the chooser's own hand, so a City Tax giver can think over what to give up, `faceUpChoiceMs` (1 minute) when a pick is face up from another seat's hand (Pickpocket's, a Counterattacker's or Dual Wield's second strike included), so the picker can read that hand, and `choiceMs` otherwise; the away seats' picks are filled at random when it ends, or as soon as everyone else has answered. Away seats never play a Decoy Trap in a window and never shorten a window: a window always runs its full `windowMs` so players who are here get their chance. The engine never plays a Decoy Trap for an away seat; an action a seat sends itself is judged the same whether or not it is marked away, so the server marks a seat back with `setAway` when it hears from it. Two things mark a seat away: the engine, when that seat's required `play` deadline passes or its pick from its own hand runs out (above), and the server, when its player has left the room. A pick from your own hand that runs out counts as a missed turn under the owner's away rule: its minute is for thinking it over, so a player who walked off would otherwise hold up every later City Tax for a minute (2 with Dual Wield, whose second strike then opens on `botDelayMs`) until their own turn timed out. The mark clears like any engine mark, when the player's own next request (not a hidden-tab read) reaches the server. A heartbeat that goes quiet marks no one, and a `window` or optional `play` deadline, or a `choice` deadline for a pick from someone else's hand (face up or face down) or a rarity, never marks anyone away. A later play in the turn that timed out opens for an away seat, so it runs on `botDelayMs` as part of the same missed turn.

## Kitties (T-59)

A kitty is a bot the host sat down: `newGame`'s last argument lists their seat ids, and those seats carry `kitty: true`. It plays at random but is not an away seat: it is never marked away, its plays are not logged as `auto`, and its phases keep their full deadlines, since a person may be picking in the same phase.

When a kitty has something to do, the phase also carries `kittyAt`, the time it does it: `openedAt + min(length / 2, kittyMs)`, with `kittyMs` 10 seconds. By the owner's rule that is 10 seconds on the 1 and 2 minute timers and half of the shorter ones (7.5 s of a face-down or rarity pick, 3.5 s of a window). `advance` treats `kittyAt` as due before the deadline, removes it, then moves the kitties:

- `play`: a random card at a random legal target. A Dual Wield goes with a random partner from the hand; with none, a random other card is played, and the Dual Wield alone only when nothing else is held. An optional play is used, not passed.
- `choice`: every kitty with an open pick picks at random. The effect goes on if nobody else has a pick open; otherwise the phase stays open to its deadline for them.
- `window`: `kittyAt` is there whenever the card, as the stack stands, hits a kitty (`hitSeatsAmong`), which everyone can see, so it never shows what a kitty holds. Going clockwise from the first seat, each kitty that is hit and holds a Decoy Trap or a Counterattack uses one half the time, picked at random if it holds several. The first to do so answers, which restarts the window, with a new `kittyAt` if the stack then hits a kitty.

A stored game from before kitties has neither field and plays on as before, so `RULES` didn't change.

## Who moves time forward

Nothing runs on a timer on the server. Every request that touches the game (a view fetch, an action, or the tick endpoint) loads the state, calls `advance(state, now)`, and saves if anything changed. Each browser in the room calls the tick endpoint when the current deadline passes, so a turn moves on even if the player whose turn it is has left.

## Saving and concurrency

The state lives in `rooms.game` next to a `version` number; `docs/design/server.md` has the full request cycle. Every writer locks the room row first, so saves never race. A save bumps `version` with `where version = $read`, but under the lock that compare is only an assertion; if it ever fails, or the database reports a deadlock, the server reruns the request (up to 3 times). After a save the server broadcasts only the new version; browsers then fetch their own view. Because `advance` and every action are pure, running a request twice on the same state gives the same result.

`isCurrentGame(value)` is false for a stored game from older rules (no `rules: 6`, or a card kind `CARD_DEFS` doesn't know). The server clears such a game before it does anything else, as if it had been abandoned, so a deploy that changes the cards never crashes on the game it finds.

## Targets

- `player` cards need a target that is another seat, not out and not shielded. A seat with no cards that is not yet out can be targeted. A play with no target is refused while such a seat exists. If no seat qualifies, the card is played with no target and its effect on a target does nothing (Adrenaline Rush still gives its extra play). A target is checked when the card is played; nothing between play and resolution can change who is shielded or out.
- A `player` card with `secondTarget` (Full Combo) needs two such targets, picked together when it is played; they may be the same seat. With no seat to target it is played with neither. When time runs out, each is picked at random.
- The engine always wants the target named. When only one seat qualifies, the browser names it, as both targets if the card takes two, and the player isn't asked (`startPlay` in `src/play/playText.ts`).
- `everyone-else` (City Tax, Corpse Explosion, Recycle) applies to every other seat that is in and not shielded, decided at resolution.
- `self` cards need no target. A `card` card (Decoy Trap, Counterattack) played as the turn's card does nothing; so does a Dual Wield played alone.

Giant Shield makes its player immune to every other player's card until their next turn starts: they can't be targeted, City Tax skips them and Corpse Explosion skips them. A shielded player's own cards still work. The played Giant Shield lies face up in front of its player (`inFront`) for as long as it protects them, out of the discard pile, so Scavenge and Raise Dead can't draw it. It goes to the discard pile when that player's next turn starts or is skipped, when they go out, or when the game ends. A card a Counterattack turns back on a shielded player does nothing to them (it is now another player's card), but the Counterattack still turns it away from its own player.

## Windows (T-31)

A window is a stack: the played card at the bottom, then each Decoy Trap and Counterattack in the order they arrived (`alibis`). Every entry answers the entry just before it. `windowOutcome(played, alibis)` in `window.ts` works out what the stack does, and the client uses the same function on a view:

1. **Which entries stand.** The last entry stands. Going down, an entry is cancelled exactly when the entry just above it is a Decoy Trap that stands. With Decoy Traps only, this is the old rule: the card stands when the count is even.
2. **Cancelled.** If the played card is cancelled, nothing happens: logged as `cancelled`, as before. One Decoy Trap on a Dual Wield play cancels both cards.
3. **Turned.** Otherwise the effect starts as `{player: played.seat, target: played.target, turned: false}`, and every Counterattack that stands, from the bottom up, turns it: the target becomes the player, and the Counterattack's seat becomes the player. A turned card is logged as `turned` with the final player and target before it resolves.

So a Decoy Trap on a Counterattack cancels the Counterattack and the card hits its first target again; a Decoy Trap on that Decoy Trap brings the Counterattack back. Once a Counterattack is in, a Decoy Trap can no longer reach the card under it, only the Counterattack. Ping-pong is allowed: the original player, now hit, may Counterattack back.

**Who may Counterattack** (`canCounterAmong(seats, played, alibis, seatId)`, also used by the client): the card, as the stack stands right now, must stand and hit that seat. A `player` card hits its target, and its second target if it has one, so either of Full Combo's players may turn it. An `everyone-else` card that is not turned hits every other seat that is in and not shielded (Recycle's player discards too, but its own card never counts as hitting it). A turned card hits only its new target, and only if that seat isn't shielded. `self` and `card` cards hit nobody, so they can't be turned. A Counterattack is never a turn card's answer to itself: the turn seat is never hit by its own card until someone turns it.

A Counterattack stops the whole effect, for a single-target card and a group card alike: nobody but the card's own player is hit. **A turned group card** hits only the player who played it, as if the Counterattack's player had played it at them alone: a turned City Tax has the City Tax player give the Counterattack's player one card of their own choice, and nobody else gives anything; a turned Corpse Explosion takes one face-down card from that player only, each round. Choices on the card go to the new player (Pickpocket's pick, Looting Spree's rarity, every face-down pick): the picker is always the strike's player. Adrenaline Rush's extra play is for the turn's player only, so a turned Adrenaline Rush gives nobody an extra play.

Away seats never answer a window, with either card.

## Strikes (T-31)

A card's effect runs as one or more strikes, each with a `Strike` (player, target, turned). A play runs one strike, or two with a Dual Wield. Each strike runs in full, with its own choice phase if it needs one, before the next starts; the choice phase keeps `strike` and `repeats` so the next strike can follow it. Before the second strike the target is checked again: a turned strike keeps its target; otherwise, if the target is no longer a legal target for the player, a random legal target is picked with the RNG (none if there is none). A second target is checked the same way, after the first. Nothing in the rules can make a legal target illegal between two strikes today, so this only guards later cards. Then the turn goes on as after any card.

A Dual Wield is only ever part of a turn play. It can't be used in a window, so it never doubles a Decoy Trap or a Counterattack there, and its partner can't be a Decoy Trap, a Counterattack or another Dual Wield (`bad-partner`), since those would do nothing twice. A Dual Wield played alone, or picked at random when time runs out, does nothing.

Doubled cards: each strike makes its own face-down picks, so a doubled Burgle picks twice and a doubled Looting Spree runs its whole loop twice; Adrenaline Rush steals twice and gives two extra plays; Tactical Planning plans two extra turns; Apprehend steals twice and skips one turn (a skip doesn't stack); No Retreat changes nothing the second time; Raise Dead discards and draws twice.

## Resolution

When a window closes, the card is cancelled if `windowOutcome` says so: it is logged as `cancelled`, stays in the discard pile, and its effect never runs (no cards move, no shield, no extra play, no choice opens). The card still uses up the play, and the turn goes on as after any card. Otherwise its strikes run, with `player` and `target` from the strike:

| Card (kind)                                | Effect                                             | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------ | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pickpocket (`pickpocket`)                  | `take-chosen`, count 1                             | If the target holds `count` or fewer, all of them move with no choice; otherwise a `cards` choice for the player, picking from the target's hand.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Burgle (`burgle`)                          | `take-random`, count 2                             | A face-down pick (see Face-down picks) of `min(count, target hand)` cards, which move to the player.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Burn (`burn`)                              | `discard-random`, count 3                          | A face-down pick of `min(count, target hand)` cards, which go to the discard pile.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| City Tax (`city-tax`)                      | `collect`, each 1                                  | Every other seat that is in, not shielded and holding a card gives one: a giver holding `each` or fewer gives them all at once, the rest each get a `cards` choice from their own hand, all at once. Their picks get `ownChoiceMs`. A shielded player can still play it.                                                                                                                                                                                                                                                                                                                      |
| Scavenge (`scavenge`)                      | `draw-discard`, count 2                            | The card is already in the discard pile. The pile is shuffled and the player draws `min(count, pile)` from it; the rest stays face up in its new order.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Decoy Trap (`decoy-trap`)                  | `cancel`                                           | Nothing, as a turn card. Its use is the window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Giant Shield (`giant-shield`)              | `shield`                                           | The player is shielded until their next turn starts, and the card moves from the discard pile to their `inFront` (see Targets).                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Adrenaline Rush (`adrenaline-rush`)        | `take-random`, count 1; `mayPlay` 1                | Steals as Burgle does, then `turn.bonusPlays` grows by `mayPlay`, even with no target. The extra play is added before the pick opens, and the optional play opens once it is in.                                                                                                                                                                                                                                                                                                                                                                                                              |
| Looting Spree (`looting-spree`)            | `loot`, count 1                                    | With a target holding cards, a `rarity` choice for the player opens (step `pull`). Once in, a face-down pick of `count` cards (step `match`). If a pulled card has the rarity picked and the target still holds cards, a new `rarity` choice opens, then a new pull, and so on; there is no way to stop early. Each pull logs its own `took`.                                                                                                                                                                                                                                                 |
| Rough 'Em Up (`rough-em-up`)               | `rough-up`, discard 2, steal 1                     | A face-down pick of `min(discard, target hand)` cards to discard (step `steal`); once in, if the target holds more cards than the player, a face-down pick of `steal` cards to steal.                                                                                                                                                                                                                                                                                                                                                                                                         |
| Purify (`purify`)                          | `discard-random`, count 4, floor 3                 | A face-down pick of `max(0, min(count, hand − floor))` cards to discard, so it never takes the target below 3. It never takes a whole hand, so it always opens a pick when it takes anything.                                                                                                                                                                                                                                                                                                                                                                                                 |
| Corpse Explosion (`corpse-explosion`)      | `explode`, each 1                                  | Goes off in rounds. Each round logs `explosion` with the player, the card and `round` (from 1; a Dual Wielded one's second strike counts on from the first strike's last round), then opens one face-down pick of `each` cards to discard from every other seat that is in, not shielded and holding a card, all in one choice phase (step `explode`). Once the round is in, if it left any of those seats with no cards, the next round starts; a round with nobody holding a card logs nothing and ends it. Each round needs a seat newly at 0, so a strike has at most one round per seat. |
| Raise Dead (`raise-dead`)                  | `draw-discard`, count 6, dropHand                  | The player's whole hand goes face up to the discard pile (the card itself is already there), then as Scavenge with 6.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Apprehend (`apprehend`)                    | `take-skip`, count 1                               | Steals as Burgle does (step `skip`); once the pick is in, the target's `skipNext` is set, logged as `marked` with `skip`. A target already skipping gets no second skip, and no log line.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Counterattack (`counterattack`)            | `reflect`                                          | Nothing, as a turn card. Its use is the window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| No Retreat (`no-retreat`)                  | `no-retreat`, plays 2                              | The first time for this seat: `noDraw` and `turnPlays = plays`, and `turn.bonusPlays` grows by `plays − 1`, so the No Retreat is this turn's one required play and the rest are optional. Logged as `marked` with `no-retreat`. Again later: nothing.                                                                                                                                                                                                                                                                                                                                         |
| Dual Wield (`dual-wield`)                  | `double`                                           | Alone: nothing. With another card: that card runs two strikes (see Strikes).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Tactical Planning (`tactical-planning`)    | `extra-turn`                                       | The player's `plannedTurns` grows by one, logged as `marked` with `extra-turn`. No turn comes now: see Turn end for when planned turns are taken.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Recycle (`recycle`, off)                   | `all-discard`, each 1, draw 3                      | The player and every other seat that is in, not shielded and holding a card discard `each`: a seat holding `each` or fewer discards them all at once, the rest each get a `cards` choice from their own hand with `discard: true`, all at once (`ownChoiceMs`). Picks go to the discard pile in seat order, then the player draws `draw` as Scavenge does. Turned: only the new player and its target discard.                                                                                                                                                                                |
| Rapid Strikes (`rapid-strikes`, off)       | `copy-chain`, take, count 1                        | A face-down pick of `count` cards to steal (step `chain`); if the player now holds another card of each stolen card's kind and the target still holds cards, a new face-down pick, and so on. Each pick logs its own `took`.                                                                                                                                                                                                                                                                                                                                                                  |
| Wildfire (`wildfire`, off)                 | `copy-chain`, discard, count 2                     | A face-down pick of `count` cards to discard (step `chain`); if the player holds a card of each discarded card's kind and the target still holds cards, a new pick, and so on. Each pick logs its own `burned`.                                                                                                                                                                                                                                                                                                                                                                               |
| Blazing Uppercut (`blazing-uppercut`, off) | `discard-random`, count 2, bigHand 8 → 4           | As Burn, but `bigHand.count` (4) when the target holds `bigHand.atLeast` (8) or more before the discard.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Switcheroo (`switcheroo`, off)             | `swap`                                             | The player and the target swap hands, logged as two `took` entries, one each way. `inFront` cards stay where they are.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Full Combo (`full-combo`, off)             | `combo`, take 1, discard 1, draw 1; `secondTarget` | A face-down pick of `take` cards to steal from the target (step `combo-discard`), then one of `discard` cards to discard from the second target (from the target when turned; step `draw`), then the player draws `draw` as Scavenge does.                                                                                                                                                                                                                                                                                                                                                    |

Moved cards are logged as `took` with the receiver, the giver, a count and the cards; each face-down pick logs its own. Cards drawn from the discard pile are logged as `drew` with the count and the cards. Discarded cards are logged as `burned` with the seat and the cards, since they land face up. Which of these a viewer sees is under Views.

A choice phase only opens when someone has something to pick; its deadline is `openedAt + ownChoiceMs` when any pick still open is from the chooser's own hand (City Tax's givers, Recycle's discarders), `openedAt + faceUpChoiceMs` when one is a face-up pick from another seat's hand (Pickpocket's, whoever picks after a Counterattack and on either Dual Wield strike; it runs out to a random card and marks nobody away), `openedAt + choiceMs` otherwise (Looting Spree's rarity, a face-down pick), or `openedAt + botDelayMs` when every chooser is away. `choose` must name exactly `count` distinct ids from the hand that choice picks from. The effect finishes, and the next phase's `openedAt` is set, at the moment the last pick arrives, the moment only away choosers are left unanswered (after a pick, or when `setAway` marks an open chooser away), or at the deadline; missing picks are filled at random with the state's RNG. Givers with no choice move at play time, before any picks; picked cards move in seat order.

A seat with `noDraw` draws nothing from the discard pile either: Scavenge does nothing for it (no shuffle, no `drew` entry), Raise Dead discards its hand and draws nothing, which leaves it with no cards, and Recycle and Full Combo do everything but the draw.

## Face-down picks (T-48, T-53, T-46)

Every card that took or discarded "random" cards from another hand (the table above) now has its player pick them face down, the owner's ruling: the picker sees the target's cards as backs, in the order the target arranged them, and gets exactly the cards at the places picked, so arranging a hand can bluff. Pickpocket's face-up pick is unchanged.

- **The choice.** A `blind` choice for the strike's player (so after a Counterattack the player who turned the card picks), from one seat, for `min(count, hand)` cards. It lasts `choiceMs`, or `botDelayMs` when the picker is away, and runs out to random places (`pickSome` on the hand) without marking anyone away, like any pick from another seat's hand.
- **Nothing to choose.** When the pick must take every card the seat holds, the choice is made with every id in id order as it is built (`picked` set), so no phase waits on it and the arrangement stays private. If every choice of a step is made that way, the step runs through at once.
- **Answering.** `choose {seat, spots}` answers all of the seat's open `blind` choices at once, one array of places per choice in phase order. A place is read against the hand as it is arranged when the answer arrives, and the ids are recorded then; the target may keep arranging until that moment.
- **Steps.** A card that picks more than once keeps going through the phase's `step`: when the picks are in, they are applied in choice order (a `blind` pick's cards move to the player, or to the discard pile with `discard`), then the step decides what comes next: another choice phase opened at that moment with its own full length, or the end of the strike. A Dual Wield's second strike starts only after the first has run every step.
- **Corpse Explosion rounds** (T-46): each round is its own step and its own choice phase, one `blind` choice per seat hit, logged first as `explosion` with `round`, so the screens can show the rounds one at a time.
- **Looting Spree** (T-53): rarity, pull, rarity, pull, each its own 15-second phase, while the pulls match.

`RULES` is 6: a choice phase may carry a `step` and choices of kind `blind`, which older code can't run, so the server clears a game saved under 5.

## After each card resolves

The turn goes on if the turn seat still holds a card and `bonusPlays > 0`: it gets an optional play (`optional: true`, `bonusPlays` drops by one), which it may use or end with `endTurn`. Otherwise the turn ends. Only a turn's first play is required, so the turn keeps no count of required plays (a game stored by an earlier build may still carry a `playsLeft` field; nothing reads it).

Nobody goes out in the middle of a turn: a seat at 0 cards stays in, can still be targeted, and can get cards back before the turn ends.

## Turn end

1. Every seat still in with an empty hand goes out, together, as one `finishOrder` group. A Giant Shield in front of one goes to the discard pile.
2. If one seat is left, it wins and is not added to `finishOrder`. If none are left, the last group ties: they are both the last `finishOrder` group and the winners. Any Giant Shield still in front of a seat goes to the discard pile.
3. Otherwise the next turn starts. If the seat whose turn ended is still in and has `extraTurns`, one is used and the same seat goes again; otherwise it is the next seat clockwise that is in. If that seat has `skipNext`, the skip is used instead: logged as `skipped`, its shield clears and its Giant Shield goes to the discard pile, it draws nothing and plays nothing, and the search goes on from that seat (its own extra turns come first). A skip therefore applies to the next turn a seat would start, extra turns included. When a seat's turn in rotation (not an extra turn) starts or is skipped, its `plannedTurns` move into `extraTurns` first, so Tactical Planning's turns follow that turn back to back, and a skip there costs only one of them. Each step uses an extra turn, uses a skip or moves one seat on, so the search ends.
4. The seat starts its turn: clear its shield and move its Giant Shield from `inFront` to the discard pile, `bonusPlays = turnPlays − 1`, and unless it has `noDraw`, draw one card if the pile has any. An extra turn is logged as `turn` with `extra: true` and draws like any turn. The `play` phase lasts `turnMs`, or `firstTurnMs` (each seat's first turn, until `firstTurnOver` is set as that turn ends), or `botDelayMs` for an away seat; an optional play later in the turn gets `turnMs` (or `botDelayMs` when away), even in a first turn.

A turn always plays one card. No Retreat's second play is optional (the owner's ruling of Dec 19): the player may play it or end the turn with `endTurn`. Left to run out, it ends the turn like any optional play, playing nothing and marking nobody away, and an away seat ends it after `botDelayMs`. A skip on a seat that goes out before its turn comes does nothing.

Scavenge and Raise Dead bring cards back from the discard pile, so a game no longer has a fixed length once the pile is empty; it ends when hands run dry at a turn end.

## Log

The engine only ever adds to `log`. Before a save the server cuts a long one with `trimLog` (`log.ts`): past `LOG_MAX` (40) entries it keeps the newest `LOG_KEEP` (20) and back to the start of that turn, and counts the dropped ones in `logStart`. The chat keeps the lines a browser has shown, a line's wording looks back no further than its own turn, and the motion layer reads only what came since a browser's last view, so the table looks the same; only a page opened anew starts its chat from the turns still kept. `logEnd` (dropped plus kept) is what tells one moment of a game from the next; the length of `log` no longer does. A browser that missed entries that are gone shows the table as it is, without animating. A game started before the cut existed has no `logStart` and keeps its whole log.

## Views (T-10)

`viewFor(state, seatId | null)` in `view.ts` is the only thing that leaves the server. `null` is a watcher: someone in the room who is not seated. It is pure and reads the state as given, so the server calls `advance(state, now)` first. A seat id that is not at the table throws, since passing one is a server bug; send `null` for anyone not seated.

```ts
interface PlayerView {
  you: string | null // the viewer's seat id, null for a watcher
  hand: Card[] | null // the viewer's own hand, face up; null for a watcher
  seats: { id; cardCount; out; shielded; inFront; away; skipNext; extraTurns; noDraw; turnPlays }[] // clockwise; extraTurns counts planned turns too
  discard: Card[] // the whole pile, face up, newest first
  drawCount: number
  turn: { seat: string; bonusPlays: number } // seat id, not index
  finishOrder: string[][]
  phase: PhaseView
  log: LogEntry[] // the newest entries once the log is cut (see Log)
  logStart?: number // how many older entries were cut
  config: { turnMs; windowMs; choiceMs; faceUpChoiceMs; ownChoiceMs; botDelayMs } // full lengths for drawing countdowns
}

type PhaseView =
  | { kind: 'play'; deadline; optional?: true }
  | {
      kind: 'window'
      played: { seat; card; target?; secondTarget?; with? }
      alibis: { seat; card }[]
      deadline
    }
  | {
      kind: 'choice'
      played
      strike: { seat; target? } // who the effect is for and who it hits, after any Counterattack
      choices: { seat; kind: 'cards' | 'rarity' | 'blind'; count; own; answered; from?; discard? }[] // own: picks from the chooser's own hand; from and discard on a face-down pick
      mine?:
        | { kind: 'cards'; count; from; cards }
        | { kind: 'rarity'; from; options }
        | { kind: 'blind'; picks: { from; count; size }[]; discard }
      round?: number // Corpse Explosion's round
      again?: true // Looting Spree's rarity pick after a pull that matched
      deadline
    }
  | { kind: 'over'; winners; tie }
```

- The whole discard pile is sent face up to every viewer, watchers included, newest first (T-45, the owner's ruling). Every card in it landed face up. Since Scavenge and Raise Dead draw from it at random, comparing the pile before and after such a draw shows which cards were drawn, even though the `drew` entry gives others only the count. That follows from the ruling and is an open point for the owner.
- A window shows the played card (with its Dual Wield) and every Decoy Trap and Counterattack with its seat. All of them are already face up on the discard pile. Skips, extra turns, No Retreat and who a card was turned on are public: every card behind them was played face up.
- A choice shows, for every chooser, only the seat, the kind, the count and whether they have answered. Picked card ids and the picked rarity never appear, not even to the receiver of a City Tax: picked cards stay in the giver's hand until the effect finishes, and the receiver sees them in their own hand only after that. The rarity itself is never sent, but the target knows which card left their hand: on a match they learn the rarity, and on a miss they learn it wasn't that card's. Since T-53 everyone else can tell that a pull matched (another rarity pick opens, with `again`), but not which rarity it was.
- `mine` is only in the viewer's own view, only while their pick is open. For `cards`, `from` is the seat whose hand they pick from and `cards` is exactly that hand: their own hand for a City Tax giver or a Recycle discarder, the target's hand for a Pickpocket chooser. Nobody else ever sees the target's cards. The target's cards are sent sorted by id, so their order says nothing about when or how they arrived, or how their player arranged them. For `rarity`, `from` is the strike's target and `options` the three rarities.
- A face-down pick shows everyone the picker, the seat picked from and whether the cards go to the discard pile. The picker's `mine` gives, for each hand, only how many to pick and how many cards it holds (`size`), never ids, kinds or which card is at which place, and the places themselves are never sent back. A taken card follows the `took` rule below; a discarded one lands face up as `burned`. A Corpse Explosion round's number is public (`round`, and the `explosion` log entry).
- `botDelayMs` is in `config` as well as the four lengths a seat that is here uses, since an away seat's phases run on it.
- A seat's `inFront` cards are face up on the table, so every viewer gets them.
- The view never includes `rng`, the draw pile's cards or order, or any other seat's cards, since any of these gives away hidden cards. Log entries are copied field by field; `play` (and its `with` and `secondTarget`), `alibi`, `counter`, `cancelled`, `turned`, `explosion` and `burned` name their cards, which landed face up. The cards of a `took` or a `drew` are sent only to the seat that got them; everyone else gets the count. A whole hand that moves or goes face up at once (Switcheroo, Raise Dead, or a hand at or under a card's count) moves in id order, so neither its new owner nor the log learns the order its cards arrived in, or the order its player arranged them in. The viewer's own `hand` is in the order they arranged it.
- A card in a view keeps its `art: 'full'`, which only appears on a card the viewer can see face up, so a hidden hand still shows nothing but its count.
- Every object in a view is new, so a view is plain JSON and editing it can never change the state.
