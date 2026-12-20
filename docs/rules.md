# Pickpocket rules

The rules agreed with the owner, in short. Card names and texts live in `src/game/cards.ts`; how the engine applies each rule is in `docs/design/engine.md`.

## Setting up

- 2 to 6 players.
- Everyone is dealt 7 cards, and 12 more go face down in the middle as the draw pile. The rest of the deck is set aside for that game: nobody sees it and nobody draws from it. The next game deals from the whole deck again.
- The first player is picked at random, then play goes clockwise.

## A turn

- Draw a card if the pile has any, then play exactly one card, unless a card lets you play more.
- A turn lasts 60 seconds, except each player's first turn of the game, which lasts 2 minutes. An extra play in that turn (after Adrenaline Rush, say) gets the usual 60 seconds. A skipped turn doesn't count as that first turn; a first turn played for you while you are away does. If a turn runs out, a random card is played at a random player.
- Hands are hidden; everyone sees how many cards each player holds.
- You can arrange the cards in your hand at any time, even during someone else's turn: drag a card to a new place (on a phone, press and hold it first). Cards you draw, steal or are given go to the right end of your hand. The order you set is kept by the table.
- Every card played opens a 7-second window, in which anyone may cancel it with a Decoy Trap, and a player it hits may turn it with a Counterattack.
- Running out of cards in the middle of a turn isn't out. Anyone with no cards when a turn ends is out. The last player holding cards wins; players who go out together at the end tie.

## Picks

- Picking a card from another player's hand (Pickpocket) or a rarity (Looting Spree): 15 seconds.
- Picking a card from your own hand to give up (City Tax) or to discard (Recycle): 1 minute, so it can be a tactical choice.
- When a pick runs out, it is made at random.
- Letting a pick from your own hand run out counts as a missed turn, the same as letting your turn run out: you are marked away, and your turns and picks are made at random after a moment until you are back at the table.

## Card rulings

- Giant Shield: other players' cards can't touch you, group cards included, until your next turn starts. The card lies face up in front of you until then, and only goes to the discard pile when that turn starts.
- Decoy Trap: cancels the card or answer just before it, another Decoy Trap or a Counterattack included.
- Counterattack: played when a card hits you. The card's own player becomes its only target, as if you had played it, so nobody else is hit, even by a group card such as City Tax or Corpse Explosion. You make the card's choices (Pickpocket's pick, Looting Spree's rarity); random stays random. Its player may Counterattack back.
- Dual Wield: another card's effect runs twice, at the same player if it can. It can't be paired with a Decoy Trap, a Counterattack or another Dual Wield.
- No Retreat: for the rest of the game you draw from neither pile, and you may play two cards a turn, this one counting as the first. The second play is optional: you may end your turn after one.
- No Retreat played as an extra play (after Adrenaline Rush, say) still gives its own extra play that turn, so that turn can have three plays. Open point for the owner: this is how the game plays today, not a ruling.
- Tactical Planning: no extra turn now. When your turn next comes round, you take two turns in a row, each with its own draw (if the pile has cards) and its own full time. Apprehended before then, you lose one of the two and still get the other. Two Tactical Plannings stack (three turns in a row), and one played with a Dual Wield counts as two. One played during those turns plans for the rotation after.
- Apprehend: the player's next turn is skipped, draw included.
- Scavenge and Raise Dead: if the discard pile holds fewer cards than they draw, take what is there.
- Corpse Explosion: repeats each time it leaves someone with no cards.

## Deprecated cards (switched off)

Six cards from the slides' deprecated section are in the game but switched off in the card pool: Recycle, Rapid Strikes, Wildfire, Blazing Uppercut, Switcheroo and Full Combo. They play by every rule above (Decoy Trap, Counterattack, Giant Shield, Dual Wield, out only at the end of a turn). The slides give them no rarity, so these were picked from what each card does, and are open points for the owner: Rapid Strikes, Wildfire and Blazing Uppercut common; Recycle and Full Combo rare; Switcheroo legendary.

Where a card's text left a choice, the engine reads it as below. Each is an open point for the owner, not a ruling.

- Recycle: everyone still in and not shielded, you included, discards a card of their own choice, all at once (the 1-minute pick); someone holding one card discards it straight away. Then you shuffle the discard pile and draw 3, or what is there. A Counterattack makes it the Counterattacker's Recycle aimed at you alone: the two of you each discard one and the Counterattacker draws 3; nobody else discards. Under No Retreat everyone still discards, but you draw nothing.
- Rapid Strikes: it repeats while you hold another card of the same kind as the one just taken. Cards taken earlier in the same Rapid Strikes count as copies.
- Wildfire: it repeats while you hold a card of the same kind as each card just discarded. Two discarded cards of the same kind need only one copy in your hand.
- Blazing Uppercut: "8 or more" is counted before anything is discarded.
- Switcheroo: you and the other player swap whole hands; a Giant Shield lying in front of someone isn't part of their hand. Turned by a Counterattack it swaps the same two hands (minus the Counterattack), so only a Decoy Trap stops it. With a Dual Wield it swaps twice with the same player, which puts the hands back.
- Full Combo: you pick two players when you play it, one to take a random card from and one to discard a random card from; it may be the same player twice. Both are hit, so either may Counterattack it; turned, both parts land on you alone. Then you shuffle the discard pile and draw 1, which can be the Full Combo itself. Under No Retreat you draw nothing. If you turn it back with a Counterattack of your own, both parts land on the player who turned it, and the other player you picked is not hit at all.
