# Pickpocket

Play: https://pickpocket-seven.vercel.app

An online card game for 3 to 6 friends. Everyone starts with 7 cards, with 12 more in the draw pile. On your turn you draw one and play one, and most cards take cards from other players. Anyone with no cards when a turn ends is out. The last player holding cards wins.

This is v1: one table that friends join from a link with a nickname. It's being built task by task; the game isn't playable yet.

## The card pool

[`config/deck.json`](config/deck.json) picks the cards in the deck: each card id with its number of copies, for example `"burgle": 4`. Set a card to 0, or leave it out, to take it out of the pool. Edit the file on GitHub and merge; the deploy that follows uses it from the next game on. Every start checks the file, and a mistake (an unknown id, a count that isn't a whole number from 0 to 20, or too few cards to deal 7 to everyone) stops the start with a message that says what to fix. CI checks it too. What each card does lives in `src/game/cards.ts`, along with the list of card ids.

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

`test:e2e` serves the built app and the API locally on a fresh database and saves screenshots to `e2e-results/screenshots/`, so run `npm run build` first. The specs share one room; each empties it through `POST /__e2e/reset`, which only the local test server (`scripts/e2e-server.ts`) answers; that server alone also answers `POST /__e2e/rig`, which hands a seat a card of a given effect and can lengthen the cancel window, so a spec doesn't depend on the deal.

CI runs the same checks on every pull request.

## How it's built

- React and TypeScript, built with Vite.
- Server functions on Vercel hold every rule, timer and hidden hand. A browser only ever receives its own view.
- Supabase Postgres stores the table, and Supabase Realtime tells browsers when it changes.

See [CLAUDE.md](CLAUDE.md) for the rules the build agents follow.
