# Pickpocket

Play: https://pickpocket-seven.vercel.app

An online card game for 2 to 6 friends. Everyone starts with 7 cards, with 12 more in the draw pile. On your turn you draw one and play one, and most cards take cards from other players. Anyone with no cards when a turn ends is out. The last player holding cards wins.

This is v1: one table that friends join from a link with a nickname. It's being built task by task; the game isn't playable yet.

## The card pool

The cards in the deck, and how many copies of each, live in the `deck_cards` table in the Supabase project. To change them, open the Supabase dashboard, pick the pickpocket project, then Table Editor > `deck_cards`. Each row is a card id with its `copies` (0 to 20) and an `enabled` tick. Change `copies`, or untick `enabled` (or set copies to 0) to take a card out of the pool, and save. No PR or redeploy: every new game reads the table when it starts, so changes apply from the next game.

Every start checks the pool, and a mistake (an unknown card id or too few cards to deal 7 to everyone) stops the start with a message in the lobby that names the row to fix. A card that has no row isn't in the deck, so a new card needs a row (its migration adds one). What each card does lives in `src/game/cards.ts`, along with the list of card ids.

Six deprecated cards from the slides are in the table switched off: `recycle`, `rapid-strikes`, `wildfire`, `blazing-uppercut`, `switcheroo` and `full-combo`. Their rows already have copies (common 4, rare 3, legendary 2), so ticking `enabled` on a row is enough to put that card in the next game. Their rules are in [`docs/rules.md`](docs/rules.md).

[`config/deck.json`](config/deck.json) holds the deck the table was seeded with, the switched-off cards at 0 copies, and the server falls back to it if the table can't be read or is empty. A test keeps it and the seed the same.

## Run it locally

You need Node 22.

```sh
npm install
npm run dev
```

## Checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

With an empty Postgres at `DATABASE_URL`:

```sh
npm run test:db
npm run test:server
npx playwright install chromium
npm run test:e2e
```

`test:e2e` serves the built app and the API locally on a fresh database and saves screenshots to `e2e-results/screenshots/`, so run `npm run build` first. The specs share one room; each empties it through `POST /__e2e/reset`, which only the local test server (`scripts/e2e-server.ts`) answers; that server alone also answers `POST /__e2e/rig`, which hands a seat a card of a given effect, deals hands down, empties the draw pile and sets the cancel and pick times, so a spec doesn't depend on the deal. `e2e/game.spec.ts` uses it to play a whole three-player game to its result.

CI runs the same checks on every pull request.

## How it's built

- React and TypeScript, built with Vite.
- Server functions on Vercel hold every rule, timer and hidden hand. A browser only ever receives its own view.
- Supabase Postgres stores the table, and Supabase Realtime tells browsers when it changes.

See [CLAUDE.md](CLAUDE.md) for the rules the build agents follow.
