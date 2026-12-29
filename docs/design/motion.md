# Motion

The contract for how Pickpocket moves. The owner approved it from the animated mockups in
`docs/design/motion-mockup/` (open `index.html`; it expects the card pictures from
`src/assets/cards/` in a `cards/` folder beside it). New motion uses these tokens and these
patterns, not new numbers.

## Tokens

Same names in CSS (`src/index.css`) and in code (`src/motion/tokens.ts`).

| Token                                             | Value                                             | Used for                                                       |
| ------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------- |
| `--dur-quick` / `QUICK_MS`                        | 160 ms                                            | small state changes                                            |
| `--dur-move` / `MOVE_MS`                          | 520 ms                                            | a card moving from one place to another                        |
| `--dur-reveal` / `REVEAL_MS`                      | 380 ms                                            | something appearing, fades                                     |
| `--stagger` / `STAGGER_MS`                        | 70 ms                                             | between cards that move in one step                            |
| `--ease-out` / `EASE_OUT`                         | `cubic-bezier(0.2, 0.8, 0.2, 1)`                  | every move                                                     |
| `ARC_PX`                                          | 30 px                                             | how high a moving card arcs                                    |
| `LIFT_MS` / `SHOW_MS` / `LAND_MS`                 | 520 / 700 / 380 ms                                | a played card: up, held in the middle, down                    |
| `LOST_SHOW_MS` / `LOST_MORE_MS` / `LOST_MOST_MS`  | 1400 / +400 / 3000 ms                             | cards taken from you: how long one is held, each more, at most |
| `--dur-banner` / `BANNER_MS`                      | 900 ms (next step after `BANNER_LEAD_MS`, 450 ms) | Corpse Explosion's round banner                                |
| `--dur-burst` / `BURST_MS`                        | 700 ms                                            | the burst on a seat an explosion hits                          |
| `--dur-field` / `FIELD_MS`                        | 1900 ms (next step after `FIELD_LEAD_MS`, 600 ms) | the force field of a Giant Shield                              |
| `--dur-flinch`                                    | 460 ms                                            | the hand a card is aimed at, jumping back and settling         |
| `--hit` / `--hit-deep`                            | `255 68 86` / `228 40 66`                         | the light under that hand                                      |
| `DEAL_MS` / `DEAL_GAP_MS` / `DEAL_MOST_MS`        | 440 / 48 / 1350 ms                                | dealing: one card's flight, the pause between two, all leaving |
| `--win` / `--win-deep`                            | `255 202 92` / `242 180 72`                       | gold light: a winner, a legendary card                         |
| `CHAT_OPEN_MS` / `CHAT_CLOSE_MS` / `CHAT_PUSH_MS` | 260 / 170 / 220 ms                                | the chat's box opening, closing, a new line pushing the rest   |
| `STEP_GAP_MS`                                     | 120 ms                                            | the pause between steps                                        |
| `--field-deep` / `--field` / `--field-light`      | `31 107 255` / `79 160 255` / `223 245 255`       | the force field                                                |

Only transform and opacity animate.

## Your turn

- Violet light gathers at your hand (`TurnAura`): it pulses once strongly as your turn starts
  (1.4 s), then breathes between 0.7 and 0.4 opacity every 2.6 s for the whole turn, through
  windows, picks and optional plays. It fades out (`--dur-reveal`) when your turn ends. Each new
  turn, an extra one too, pulses again. It sits on the table under everything else, takes no
  press, and someone watching never sees it.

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

## The chat

Its box opens out of its button (a clip of the box, from the part the button covers) while what is in it
rises a little, and closes back the same way, faster. In the open box a new line comes in at the foot
and pushes the others up, unless you are reading further up. Your own message shows at once at 0.55
opacity and turns solid (`--dur-quick`) when the server has it. Writing too fast shakes the field once
(300 ms, 5 px) and Send fills up again from its left for as long as the wait is. Reduced motion: the box
is just there, lines jump, nothing shakes, and Send stays grey until it can send.

## Buttons

Every button, room rows and the book's controls too, goes down under the finger (`feelPresses`): 2 px
lower, 4.5% smaller (a wide one by 10 px at most) and darker in `PRESS_DOWN_MS` (80 ms), stays down
until let go and at least `PRESS_HOLD_MS` (120 ms), and springs back in `PRESS_UP_MS` (240 ms,
`SPRING`). With a mouse it shrinks towards the pointer, which so stays on it: let go of beside it, it would press nothing. The press itself goes on at once. A button that is off doesn't move, nor does any with
reduced motion. Cards and the players you pick have a feel of their own.

Copy link keeps its size: its two texts share one place. When the link is copied, a green tick draws
itself (260 ms) and the button lights up once (360 ms).

These two are the only ones to animate brightness, on something as small as a button.

## Card pictures

- No placeholder: a card shows once its picture has loaded, fading in over `--dur-reveal` if it had to
  wait. The game fetches every card's picture while people join (`src/table/cardPictures.ts`), so at
  the table they are there already. After `PICTURE_WAIT_MS` (2 s), or if its picture fails, a card
  shows with its name and rules and no picture, which fades in if it still comes. Reduced motion: no
  fade for the card.

## Cards moving

Steps come from the change between two views plus their new log entries (`motionSteps`), and use
only what the newer view lets that viewer see. They play one at a time, in log order, with
`STEP_GAP_MS` between them.

| What happened                                    | What moves                                                                                                                                                                                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A turn starts with a draw                        | A back slides from the deck to the player's fan; into your hand it turns face up as it lands on its place                                                                                                                                           |
| A card is played (and Decoy Trap, Counterattack) | It lifts from the hand (a back from another player's fan, turning face up), shows large in the middle for `SHOW_MS`, then lands on the discard pile, or in front of its player for a Giant Shield. A Dual Wield goes straight to the pile beside it |
| Cards taken or given                             | Backs slide from one hand to the other, turning face up only for the player who takes them. Whoever loses them sees more (below)                                                                                                                    |
| Cards burned or discarded                        | They fly from the hand to the discard pile, turning face up                                                                                                                                                                                         |
| Cards drawn from the pile                        | They fly from the discard pile to the hand, face up only into yours                                                                                                                                                                                 |
| A Giant Shield goes up after its window          | It moves face up from the discard pile, where its play left it while the window was open, to in front of its player                                                                                                                                 |
| ... then, or when its play puts it there at once | A force field goes up round that player's cards (below). A Giant Shield that is cancelled shows none                                                                                                                                                |
| A Giant Shield drops                             | It moves from in front of its seat to the discard pile                                                                                                                                                                                              |
| Corpse Explosion, each round                     | A banner "Explosion N", then a burst on each player hit and that round's cards flying to the pile together                                                                                                                                          |

A card's picture and words are one sheet, laid out at one width and scaled to the card, so nothing on
it changes from your hand to the enlarged copy, through the air, to the pile.

Several cards in one step stagger by `STAGGER_MS`. A card on its way doesn't show at its
destination until it lands: your hand and the cards in front of a seat keep its place empty, a fan
and the discard pile count it on landing. An explosion's burst plays out in full after its cards
land.

### Dealing

When a game starts while you are in its lobby, the deck deals everyone's first cards round the table,
one each at a time from whoever starts, in under two seconds however many play. Your cards turn face
up on the way, and each can be pressed as soon as it lands. The deck counts the cards until they have
left it. The starter's own draw follows. A page opened during a game, a game someone has already
played in, and reduced motion deal nothing: the cards are there.

In the lobby, whoever sits down while you are there is dealt in too: their three cards come from the
middle and fan out (420 ms, `--stagger` apart), then their name shows. Nobody who was there before you
moves. Reduced motion: they are just there.

### A card you play

It goes up the moment you play it, before the server has answered (`src/play/earlyPlay.ts`): your
table shows the play as the server will, the card on its way to the discard pile, and says
"Playing…". The server's view then takes over and only moves what the card did. If the play is
refused, the card is back in your hand at once with the reason. The game log, and everyone else's
table, show the play only once the server has it.

### Who a card is aimed at

As a card aimed at a player reaches the middle, their hand jumps back from it once (6 px, 9 px for
your own) and settles, and red light stays under it until the card is done with them: through the
window and the picks after it. The light goes when a Decoy Trap cancels the card, comes back when
another cancels that, and moves to whoever a Counterattack turns it on. A card that hits everyone
lights no one. Your own play shows it at once, like the card. Reduced motion: only the light, still.

### A cancelled card

While a card stands cancelled, "Cancelled" is stamped down a little crooked and a red line strikes out
the play above it, both as the Decoy Trap reaches the middle. If another Decoy Trap brings the card
back, both go. Reduced motion: they are just there.

### Legendary cards

A legendary card played catches the light as it reaches the middle: a gold glow comes and goes round
it (900 ms) and one sweep of light crosses it (620 ms). Common and rare cards don't.

### The end of a game

The result waits until the last cards have landed. Then it opens from its middle in gold (520 ms), its
places and buttons rise in one after another, gold light comes up under the winner's hand and stays,
and coins burst from there once, up fast and down with their own weight (`WinCoins`, at most 1.9 s).
Everyone sees it at the winner's seat, smaller than at your own hand; players who tie each get some.
A page opened on a finished game shows the gold and no burst. The opening is the one place that
animates a clip. Reduced motion: no coins, and the result and the light are just there.

### Cards taken from you

Only you know which of your cards go, so only you see it, from your own hand before and after. They
lift from your hand face up (`LIFT_MS`), stop side by side over the middle of the table, as large as
a played card if they fit, for `LOST_SHOW_MS` plus `LOST_MORE_MS` for each card after the first (at
most `LOST_MOST_MS`), then fly to whoever took them (`MOVE_MS`), turning face down on the way. They
keep this pace even when other steps wait and play faster, but never stand over a window or a pick
that waits for your answer: they leave at once when one opens, and don't stop at all while one is open. Everyone else sees backs slide across as
before. Reduced motion: they fade in and out in place, for the same time.

### The force field

A wall of blue mirrors standing in a half circle round the player's cards, its front to the piles
(`dome.ts` is the shape, `field.ts` measures the table and lays the wall out, `ForceField.tsx` draws
it). It is thickest and brightest at the front and thins out to nothing at its feet. A light flashes
at the front, the mirrors switch on from there backwards, a second sweep of light crosses them from
one side to the other, and it all fades.

- It is measured from the cards on screen when it goes up, so it fits any hand and any table size.
  On a computer it takes in the Giant Shield lying in front of the seat.
- Your own field stays on the screen, under whatever stands over your hand. Beside a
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
  still, and the banner, cards taken from you and the force field, its mirrors already up, fade in and out
  without moving.
