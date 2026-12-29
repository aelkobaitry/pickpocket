# Pickpocket

Play: https://pickpocket-seven.vercel.app

An online card game for 2 to 6 friends at one table. Everyone starts with 7 cards. On your turn you draw one and play one, and most cards steal or burn other players' cards. Anyone with no cards when a turn ends is out. The last player holding cards wins.

## How to play

The same rules are in the game: press **How to play** on the first screen or in the lobby. The full rulings are in [`docs/rules.md`](docs/rules.md).

### Joining

- Open https://pickpocket-seven.vercel.app. It opens on a list of rooms, each with a game of its own.
- Type a nickname, then press **Create room** and choose public or private, pick a room from the list, or press **Enter code** with the code a friend gives you. Nicknames are 1 to 16 characters, different from everyone else's in the room. A room is named after whoever made it, and at most 20 can be open at once.
- The host, the player seated longest, presses **Start the game** once at least 2 are seated.
- If a game is already on, you get a seat in the next one. If all 6 seats are taken, you watch, and get a seat when one frees up.
- A private room is not in the list; its code or link gets people in. The host can switch it in the lobby.
- In the lobby the host can remove a player with the × on their seat. They can't rejoin that room. Nobody can remove the person who made the room.
- The lobby shows the room's code, and **Copy link** gives a link that opens the room.
- A room closes when its last player leaves. If everyone in it closes the page, it waits 10 minutes in the lobby, and 2 minutes during a game or on its results.

### Setting up

- Everyone is dealt 7 cards, and 12 more go face down in the middle as the draw pile. The rest of the deck sits out that game.
- The first player is picked at random, then play goes clockwise.
- Hands are hidden; everyone sees how many cards each player holds.

### Your turn

- Draw a card if the draw pile has any, then play exactly one card, unless a card lets you play more.
- A turn lasts 60 seconds. Your first turn of each game lasts 2 minutes. An extra play in a turn (after Adrenaline Rush, say) gets the usual 60 seconds.
- If your time runs out before you've played, a random card from your hand is played at a random player, and you are marked away: your turns and picks are made for you at random until you are back at the table. If an extra play runs out, your turn just ends.
- On a phone, tap a card to see it larger, then tap it again to play it. With a mouse, point at a card to see it larger and click to play it. A card aimed at a player then asks you which one, unless only one can be hit: then it goes straight to them.

### Answering a card: the 7-second window

Every card played opens a 7-second window. In it anyone may cancel the card with a **Decoy Trap**, and a player the card hits may turn it back on its player with a **Counterattack**. A card in your hand that can answer rises and glows. A Decoy Trap can cancel another Decoy Trap or a Counterattack too.

### Picks

- **From another player's hand, face up**: Pickpocket shows you their hand; pick within 1 minute.
- **Face down**: a card that takes or discards "random" cards from a hand has you pick them face down. You see that player's cards as backs, in the order they arranged them, and get exactly the cards at the places you pick. A face-down pick lasts 15 seconds. Everyone sees who is picking from whom; nobody sees which cards are where.
- **A rarity** (Looting Spree): 15 seconds.
- **Giving up a card from your own hand** (City Tax): 1 minute, so you can choose with care.
- A pick that runs out is made at random. Letting a pick from your own hand run out marks you away, the same as letting your turn run out.

### Your hand

Arrange your hand at any time, even on someone else's turn: drag a card to a new place (on a phone, press and hold it first). Cards you draw, steal or are given go to the right end. The order you set is kept, and it is the order your cards sit in when someone picks from you face down, so you can bluff.

### The discard pile

The discard pile is face up. Tap or click it to look through every card in it, newest first, burned and discarded cards included.

### Going out, winning and ties

- Running out of cards in the middle of a turn isn't out. Anyone with no cards when a turn ends is out.
- The last player holding cards wins.
- Players who go out together at the end of the same turn tie.

## The cards

The standard deck holds 56 cards: 7 common cards with 4 copies each, 6 rare cards with 3 copies each and 5 legendary cards with 2 copies each. A card's border shows its rarity. Each card below has its text as printed, then in italics its ruling from [`docs/rules.md`](docs/rules.md). How to play shows only the printed text.

### Common: 4 copies each

- **Pickpocket**: Look at another player's hand and steal 1 card. _You see their hand face up and pick within 1 minute._
- **Burgle**: Steal 2 random cards from another player. _A face-down pick._
- **Burn**: Take 3 random cards from another player and discard them. _A face-down pick._
- **City Tax**: Every other player must give you 1 card of their choice. _Each player has 1 minute to choose._
- **Scavenge**: Discard this card, then shuffle the discard pile and draw 2 cards from it. _If the pile holds fewer, you take what is there._
- **Decoy Trap**: Play at any time to counter the effect of another card (including all modifying cards with it). _It cancels the card or answer just before it, another Decoy Trap or a Counterattack included._
- **Giant Shield**: You are immune to other player's card effects until your next turn. _Group cards included. It lies face up in front of you until your next turn starts._

### Rare: 3 copies each

- **Adrenaline Rush**: Steal 1 random card from another player. You may play another card this turn. _A face-down pick; the extra play gets its own 60 seconds._
- **Looting Spree**: Choose a card rarity, then steal 1 random card from another player. If it matches, repeat this effect on the same player. _Pick a rarity, then a face-down card, again and again while it matches and they hold cards. You can’t stop early._
- **Apprehend**: Steal 1 random card from another player, then skip their next turn. _A face-down pick; the skipped turn includes its draw._
- **Rough ’Em Up**: Take 2 random cards from another player and discard them. If they still have more cards than you, steal 1 random card from them. _Pick 2 face down to discard, then, if they still hold more than you, 1 to steal._
- **Purify**: Take up to 4 random cards from another player and discard them. This cannot reduce their hand below 3 cards. _You pick only as many face-down cards as leave them 3._
- **Corpse Explosion**: Take 1 random card from every other player and discard them. If this eliminates a player, repeat this effect. _It goes off in rounds, Explosion 1, 2, 3: each round you pick one face-down card from each player it hits, and it goes off again if a round leaves someone with none._

### Legendary: 2 copies each

- **Raise Dead**: Discard your hand, then shuffle the discard pile and draw 6 cards. _If the pile holds fewer, you take what is there._
- **Counterattack**: Play this when targeted by another player's card. That player becomes the target of their card as if you played it. _Its player becomes the only target, even of a group card, and you make the card’s choices. They may Counterattack back._
- **No Retreat**: For the rest of game, you cannot draw cards from the draw or discard pile, but you can play two cards a turn (including this one). _The second play is optional: you may end your turn after one._
- **Dual Wield**: Play this with another card to trigger that card's effect twice (target the same player if possible). _It can’t be paired with a Decoy Trap, a Counterattack or another Dual Wield._
- **Tactical Planning**: Next turn, take an extra turn. _No extra turn now: next time round you take two turns in a row, each with its own draw and full time. Two of them stack._

### Switched-off cards

Six more cards from the slides' deprecated section are in the game but switched off in the standard deck: Recycle, Rapid Strikes, Wildfire, Blazing Uppercut, Switcheroo and Full Combo. Their texts are in [`src/game/cards.ts`](src/game/cards.ts) and how they play is in [`docs/rules.md`](docs/rules.md). The card pool section below says how to switch one on.

## The card pool

The cards in the deck, and how many copies of each, live in the `deck_cards` table in the Supabase project. To change them, open the Supabase dashboard, pick the pickpocket project, then Table Editor > `deck_cards`. Each row is a card id with its `copies` (0 to 20) and an `enabled` tick. Change `copies`, or untick `enabled` (or set copies to 0) to take a card out of the pool, and save. No PR or redeploy: every new game reads the table when it starts, so changes apply from the next game.

Every start checks the pool, and a mistake (an unknown card id or too few cards to deal 7 to everyone) stops the start with a message in the lobby that names the row to fix. A card that has no row isn't in the deck, so a new card needs a row (its migration adds one). What each card does lives in `src/game/cards.ts`, along with the list of card ids.

The six switched-off cards are in the table with `enabled` unticked: `recycle`, `rapid-strikes`, `wildfire`, `blazing-uppercut`, `switcheroo` and `full-combo`. Their rows already have copies (common 4, rare 3, legendary 2), so ticking `enabled` on a row is enough to put that card in the next game.

[`config/deck.json`](config/deck.json) holds the deck the table was seeded with, the switched-off cards at 0 copies, and the server falls back to it if the table can't be read or is empty. A test keeps it and the seed the same. The card list above and the in-game How to play show this standard deck, since browsers never read the table; a test keeps the list above in step with `src/game/cards.ts` and `config/deck.json`.

## Playing with kitties

Short of people? As the host, press **Add kitty** in the lobby. Each press seats one bot (Yoda, Patchie, Skye, Tumble, Cleo or Leia), up to the table's 6 players, and the × on a kitty sends it away. Kitties play random cards, about 10 seconds into their turn. If you leave and only kitties are left playing, their game ends.

## For developers

### Run it locally

You need Node 22.

```sh
npm install
npm run dev
```

`npm run dev` serves the front end alone. `npm run dev:previews` serves the preview screens instead: made-up data and no server, one page each, for example `/previews/6`, `/previews/cards` or `/previews/how-to-play`; [CLAUDE.md](CLAUDE.md) lists every one. They are for tests and development only, and the live build leaves them out.

### Checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
npm run build:previews
```

With an empty Postgres at `DATABASE_URL`:

```sh
npm run test:db
npm run test:server
npx playwright install chromium webkit
npm run test:e2e
```

`test:e2e` serves the built app and the API locally on a fresh database and saves screenshots to `e2e-results/screenshots/`, so run `npm run build` first, and `npm run build:previews` for the preview screens (`dist-previews/`, never deployed). Tests run side by side, and each worker starts a test server (`scripts/e2e-server.ts`) with a database of its own (`e2e/support.ts`). After each test `POST /__e2e/reset` closes every room, which only that server answers; it alone also answers `POST /__e2e/rig`, which hands a seat a card of a given effect, deals hands down, empties the draw pile and sets how long a cancel window and a kitty's wait last. Nothing in these tests is left to chance: the deals, who starts and the kitties' names are the same in every run (`TEST_SEED=2 npm run test:e2e` tries others), and the game's clock stands still until a spec lets a window or pick run out, or the kitties move, through `POST /__e2e/pass`. `e2e/game.spec.ts` uses it to play a whole three-player game to its result.

CI runs the same checks on every pull request, and on every push to `main` or a `hotfix/` branch.

Each night at 05:47 UTC, [Nightly deals](.github/workflows/nightly-deals.yml) runs the end-to-end tests on four random deals, to find bugs that only a rare deal shows. It never holds up a merge. A failed job is named after its seed, and its summary lists the tests that failed; to deal the same cards again, run the workflow by hand with that seed, or `TEST_SEED=<seed> npm run test:e2e`. The server prints a fingerprint of the game on the table each time a test clears it, so two runs of one seed can be compared (with `--workers=1`, or the tests' games come out mixed). Most tests hand out the cards they need, so the random deals matter most in the full games against kitties.

### Releases

Work merges to `main`, and the live game is built from `production`, which changes only when a [release](https://github.com/aelkobaitry/pickpocket/releases) is published: that puts its version live by itself once its tests have passed. [`docs/releases.md`](docs/releases.md) has the steps. `main` has a test site and a test database of its own.

### How it's built

- React and TypeScript, built with Vite.
- Server functions on Vercel hold every rule, timer and hidden hand. A browser only ever receives its own view.
- Supabase Postgres stores the table, and Supabase Realtime tells browsers when it changes.
- Card names, texts and effects are data in `src/game/cards.ts`; the rules engine in `src/game/` never names a card.

See [CLAUDE.md](CLAUDE.md) for the rules the build agents follow.
