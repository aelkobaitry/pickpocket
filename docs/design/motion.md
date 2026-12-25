# Motion

The contract for how Pickpocket moves. The owner approved it from the animated mockups in
`docs/design/motion-mockup/` (open `index.html`; it expects the card pictures from
`src/assets/cards/` in a `cards/` folder beside it). New motion uses these tokens and these
patterns, not new numbers.

## Tokens

Same names in CSS (`src/index.css`) and in code (`src/motion/tokens.ts`).

| Token                                        | Value                                                                    | Used for                                    |
| -------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------- |
| `--dur-quick` / `QUICK_MS`                   | 160 ms                                                                   | small state changes                         |
| `--dur-move` / `MOVE_MS`                     | 520 ms                                                                   | a card moving from one place to another     |
| `--dur-reveal` / `REVEAL_MS`                 | 380 ms                                                                   | something appearing (the pill), fades       |
| `--stagger` / `STAGGER_MS`                   | 70 ms                                                                    | between cards that move in one step         |
| `--ease-out` / `EASE_OUT`                    | `cubic-bezier(0.2, 0.8, 0.2, 1)`                                         | every move                                  |
| `--spring`                                   | `linear(0, 0.22 9%, 0.69 22%, 1.06 38%, 1.1 46%, 1.03 62%, 0.99 78%, 1)` | the pill's pop                              |
| `ARC_PX`                                     | 30 px                                                                    | how high a moving card arcs                 |
| `LIFT_MS` / `SHOW_MS` / `LAND_MS`            | 520 / 700 / 380 ms                                                       | a played card: up, held in the middle, down |
| `--dur-banner` / `BANNER_MS`                 | 900 ms (next step after `BANNER_LEAD_MS`, 450 ms)                        | Corpse Explosion's round banner             |
| `--dur-burst` / `BURST_MS`                   | 700 ms                                                                   | the burst on a seat an explosion hits       |
| `--dur-field` / `FIELD_MS`                   | 1900 ms (next step after `FIELD_LEAD_MS`, 600 ms)                        | the force field of a Giant Shield           |
| `STEP_GAP_MS`                                | 120 ms                                                                   | the pause between steps                     |
| `--aura`                                     | `#f2c75c`                                                                | the turn glow and the pill                  |
| `--field-deep` / `--field` / `--field-light` | `31 107 255` / `79 160 255` / `223 245 255`                              | the force field, the same in both looks     |

Only transform and opacity animate.

## Your turn

- A gold glow round the table's edge (`TurnAura`): it pulses once strongly as your turn starts
  (1.4 s), then breathes between 0.7 and 0.4 opacity every 2.6 s for the whole turn, through
  windows, picks and optional plays. It fades out (`--dur-reveal`) when your turn ends. Each new
  turn, an extra one too, pulses again. It sits on the table under everything else, takes no
  press, and someone watching never sees it.
- While you have a card to play, a gold "Your turn" pill with your timer pops in over your hand
  (`TurnPill`), and the header's turn line and timer step aside so neither shows twice. It straddles
  the hand's top edge without taking room, so nothing on the table moves as it comes and goes. On a
  phone on its side it shares the line under your hand.

## Whose turn

- A gold coin with a star sits right of the name of whoever's turn it is (yours too). Every name
  keeps the coin's room, so nothing moves as the turn passes. When it passes, a copy of the coin
  slides from the last name to the next over `MOVE_MS` with `EASE_OUT` (`useCoinSlide`), drawn
  above the table and taking no press; the coin at the new name shows when it lands. Reduced motion:
  the coin just moves.

## The rule book

How to play opens as a book (`src/rules/HowToPlay.tsx`; tokens in `src/motion/tokens.ts`).

- It rises over the dimmed screen from below, small and tipped back (`BOOK_RISE_MS`, 420 ms,
  `EASE_OUT`), then its leather cover swings open round the spine (`BOOK_OPEN_MS`, 700 ms,
  `COVER_EASE`). On a phone the cover fades as it swings past the page's edge.
- A page turns from its outer edge over the spine: `rotateY` round the spine through 180°, lifting a
  little at the halfway point, with a shadow running across it (`PAGE_TURN_MS`, 620 ms,
  `PAGE_EASE`). Its back is drawn on the other face, and the page under it already shows. A turn
  asked for while one runs, or while the cover opens, follows it.
- Closing sinks and fades the book and the dimming (`BOOK_CLOSE_MS`, 260 ms).
- Reduced motion: no rise, no cover and no turn; the book fades in, pages swap with a
  `--dur-quick` fade, and closing only fades.

## Card pictures

- Until a card's picture loads, its place shows the card back's colours with a soft shimmer, and
  the picture fades in over `--dur-reveal`. A picture already loaded shows at once. Reduced motion:
  no shimmer.

## Cards moving

Steps come from the change between two views plus their new log entries (`motionSteps`), and use
only what the newer view lets that viewer see. They play one at a time, in log order, with
`STEP_GAP_MS` between them.

| What happened                                    | What moves                                                                                                                                                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A turn starts with a draw                        | A back slides from the deck to the player's fan; into your hand it turns face up as it lands on its place                                                                                                                                           |
| A card is played (and Decoy Trap, Counterattack) | It lifts from the hand (a back from another player's fan, turning face up), shows large in the middle for `SHOW_MS`, then lands on the discard pile, or in front of its player for a Giant Shield. A Dual Wield goes straight to the pile beside it |
| Cards taken or given                             | Backs slide from one hand to the other, turning face up only for the player who takes them                                                                                                                                                          |
| Cards burned or discarded                        | They fly from the hand to the discard pile, turning face up                                                                                                                                                                                         |
| Cards drawn from the pile                        | They fly from the discard pile to the hand, face up only into yours                                                                                                                                                                                 |
| A Giant Shield goes up after its window          | It moves face up from the discard pile, where its play left it while the window was open, to in front of its player                                                                                                                                 |
| ... then, or when its play puts it there at once | A force field goes up round that player's cards (below). A Giant Shield that is cancelled shows none                                                                                                                                                |
| A Giant Shield drops                             | It moves from in front of its seat to the discard pile                                                                                                                                                                                              |
| Corpse Explosion, each round                     | A banner "Explosion N", then a burst on each player hit and that round's cards flying to the pile together                                                                                                                                          |

Several cards in one step stagger by `STAGGER_MS`. A card on its way doesn't show at its
destination until it lands: your hand and the cards in front of a seat keep its place empty, a fan
and the discard pile count it on landing. An explosion's burst plays out in full after its cards
land.

### The force field

A wall of blue mirrors standing in a half circle round the player's cards, its front to the piles
(`dome.ts` is the shape, `field.ts` measures the table and lays the wall out, `ForceField.tsx` draws
it). It is thickest and brightest at the front and thins out to nothing at its feet. A light flashes
at the front, the mirrors switch on from there backwards, a second sweep of light crosses them from
one side to the other, and it all fades.

- It is measured from the cards on screen when it goes up, so it fits any hand, any table size and
  either look. On a computer it takes in the Giant Shield lying in front of the seat.
- Your own field stays on the screen, off the dock and under whatever stands over your hand. Beside a
  hand as wide as a phone it squares up at the sides to clear the cards, and keeps a bend at the front.
- Names, badges, the turn coin and counts stay in front of it.
- Its glow and mirrors only fade and scale. The blurs and the mask are in the glow, which moves as one
  picture, so they are drawn once; each mirror carries its own share of the fade instead.

## Rules the layer keeps

- It never takes a press (`pointer-events: none`, `inert`) and never delays the game.
- When views come faster than the steps play, the steps double in speed once three are waiting,
  and past twelve they are dropped; the table then shows the truth at once.
- A step whose places aren't on screen is skipped. A hidden tab drops everything, and views that
  come while it is hidden queue nothing.
- A step that fails drops everything too, so no card stays held back.
- Reduced motion: nothing travels and nothing pulses; cards just appear in place, the glow holds
  still, and the banner and the force field, its mirrors already up, fade in and out without moving.
