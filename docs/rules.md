# Pickpocket rules

The rules agreed with the owner, in short. Card names and texts live in `src/game/cards.ts`; how the engine applies each rule is in `docs/design/engine.md`.

## Setting up

- 2 to 6 players.
- Everyone is dealt 7 cards, and 12 more go face down in the middle as the draw pile. The rest of the deck is set aside for that game: nobody sees it and nobody draws from it. The next game deals from the whole deck again.
- The first player is picked at random, then play goes clockwise.

## A turn

- Draw a card if the pile has any, then play exactly one card, unless a card lets you play more.
- A turn lasts 60 seconds. If it runs out, a random card is played at a random player.
- Hands are hidden; everyone sees how many cards each player holds.
- Every card played opens a 7-second window, in which anyone may cancel it with a Decoy Trap, and a player it hits may turn it with a Counterattack.
- Running out of cards in the middle of a turn isn't out. Anyone with no cards when a turn ends is out. The last player holding cards wins; players who go out together at the end tie.

## Picks

- Picking a card from another player's hand (Pickpocket) or a rarity (Looting Spree): 15 seconds.
- Picking a card from your own hand to give up (City Tax): 5 minutes, so it can be a tactical choice.
- When a pick runs out, it is made at random.
- Letting a pick from your own hand run out counts as a missed turn, the same as letting your turn run out: you are marked away, and your turns and picks are made at random after a moment until you are back at the table.

## Card rulings

- Giant Shield: other players' cards can't touch you, group cards included, until your next turn starts. The card lies face up in front of you until then, and only goes to the discard pile when that turn starts.
- Decoy Trap: cancels the card or answer just before it, another Decoy Trap or a Counterattack included.
- Counterattack: played when a card hits you. The card's own player becomes its only target, as if you had played it, so nobody else is hit, even by a group card such as City Tax or Corpse Explosion. You make the card's choices (Pickpocket's pick, Looting Spree's rarity); random stays random. Its player may Counterattack back.
- Dual Wield: another card's effect runs twice, at the same player if it can. It can't be paired with a Decoy Trap, a Counterattack or another Dual Wield.
- No Retreat: for the rest of the game you draw from neither pile, and you may play two cards a turn, this one counting as the first. The second play is optional: you may end your turn after one.
- No Retreat played as an extra play (after Adrenaline Rush, say) still gives its own extra play that turn, so that turn can have three plays. Open point for the owner: this is how the game plays today, not a ruling.
- Tactical Planning: you take an extra turn straight after this one, with its own draw.
- Apprehend: the player's next turn is skipped, draw included.
- Scavenge and Raise Dead: if the discard pile holds fewer cards than they draw, take what is there.
- Corpse Explosion: repeats each time it leaves someone with no cards.
