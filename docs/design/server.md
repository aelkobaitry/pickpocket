# Server design (T-11 to T-14)

The server is Vercel functions in `api/` with shared code in `server/`. It owns the room, the people in it and the game; browsers only ever get their own view (`viewFor`) and a version number. Schema: `supabase/migrations/20261218000000_initial_schema.sql`.

## Tables

**`rooms`**: one row, `id = 'main'`, created by the migration. Columns: `version` (bigint, the compare-and-swap key), `game` (the engine's `GameState` as jsonb, null before the first game), `game_number`, `updated_at`.

The current game lives on the room row instead of a `games` table because one row then guards everything: every write (join, leave, start, action, tick) bumps the same `version`, so a start can't race a join and the broadcast is one number per room. v1 keeps no game history; a finished game stays in `game` (phase `over`) for the results screen until the next start replaces it.

**`people`**: one row per person in the room.

| Column       | Notes                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `id`         | uuid; also the engine seat id                                                                                           |
| `nickname`   | stored trimmed, 1-16 characters; unique per room on `lower(nickname)`                                                   |
| `token_hash` | SHA-256 of the browser's token, unique; null only for `left`                                                            |
| `status`     | `seated`, `waiting`, `watching` or `left`                                                                               |
| `seat_order` | from `people_seat_order_seq`, set exactly when `seated`; the lowest is the host and the order seats are dealt clockwise |
| `joined_at`  | promotion order for `waiting` and `watching`                                                                            |
| `last_seen`  | updated by every authenticated request                                                                                  |

A trigger refuses a ninth `seated` row per room. The server checks first and returns a clean error; the trigger is the backstop and is race-free because every write transaction locks the room row first (see the request cycle).

Access: row-level security on for both tables with no policies, and `anon` and `authenticated` have every privilege revoked (Supabase grants new public tables to them by default). The server connects as `postgres`, which owns the tables, so RLS doesn't apply to it. Never `force row level security`. The tables are not in the Realtime publication.

## Statuses

- `seated`: at the table. While a game runs, the seated people are exactly the game's seats (minus anyone `left`).
- `waiting`: joined while a game runs and will get a seat in the next game. Someone joining mid-game is `waiting` if `seated + waiting < 8`, else `watching`.
- `watching`: no seat is free for them. Watchers see the `viewFor(state, null)` view.
- `left`: was seated in the running game and pressed leave. The row stays so the table can show their nickname while their seat plays as a bot; the token is cleared, so it no longer works. Nickname stays reserved until the row is deleted.

Joining with no game running (none yet, or the last one is over): `seated` if fewer than 8 are seated, else `watching`.

## Authentication

`join` makes a token from 32 bytes of `crypto.getRandomValues`, base64url, returned once and kept in the browser's `localStorage`. Only `sha256(token)` (32 bytes) is stored. Every other endpoint needs `Authorization: Bearer <token>`; the server hashes it and looks up `people.token_hash`. Unknown token: `401 {error: 'unknown-token'}` and the browser shows the join screen with the old nickname filled in.

## Database access

The `postgres` npm package (added in T-12) over `POSTGRES_URL`, Supabase's transaction pooler, with `prepare: false` because the pooler can't keep prepared statements. One client per function instance, created lazily in `server/db.ts`. Transactions use `sql.begin`. `SUPABASE_SECRET_KEY` is used only for the Realtime broadcast.

## Request cycle

Every request that may change the room:

1. `begin`; read `rooms` (`version`, `game`) and the room's `people`.
2. Authenticate; update the caller's `last_seen`.
3. `game = advance(game, now)`, then the presence rules below, then the request's own change (`applyAction`, join, leave, start). An engine error returns `409 {error}` and saves nothing.
4. If nothing changed, commit and return the current `version`.
5. Otherwise `update rooms set game = $game, version = version + 1, updated_at = now() where id = 'main' and version = $read returning version` first, then any `people` writes, then commit. Zero rows means someone saved first: roll back and rerun from step 1, up to 3 attempts, then `503 {error: 'busy'}`.
6. After commit, broadcast `{version}` on the Realtime channel `room:main` (event `version`) via the Realtime REST broadcast endpoint with the secret key. A failed broadcast is logged, not retried; browsers also poll `view` every 15 s.

A `last_seen` update alone doesn't bump `version`; nobody else's view depends on it. The room update comes before any `people` write so the row lock serializes writers; a concurrent writer blocks on it, then sees the new version and updates zero rows. Steps 1-4 are pure given the rows and `now`, so a rerun is safe.

## Endpoints

All `POST` with JSON bodies except `view`. Every response that changes nothing still returns `version`. Times are ms since the epoch; `serverNow` lets a browser correct its clock for countdowns.

| Endpoint    | Body                                                    | Response                                                              | Notes                                                                                                                                                               |
| ----------- | ------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `join`      | `{nickname}`                                            | `{token, you: {id, status}, version}`                                 | No auth. Nickname is NFC-normalized and trimmed first. `400 bad-nickname`, `409 nickname-taken`.                                                                    |
| `leave`     | `{}`                                                    | `{version}`                                                           | No game running: row deleted, then promotions. Seated in a running game: `left`, token cleared, `setAway(true)`. Waiting or watching: row deleted.                  |
| `GET view`  | none                                                    | `{version, serverNow, room: {people, hostId, gameNumber}, you, game}` | `people`: `{id, nickname, status, isHost, away}` in seat order then join order. `game` is `viewFor(game, seatIdOrNull)` or null. Advances and saves like any write. |
| `start`     | `{}`                                                    | `{version}`                                                           | Host only (`403 not-host`); no running game (`409 game-running`); 3-8 seated (`409 not-enough-players`).                                                            |
| `action`    | `{action}`: `play`, `alibi` or `choose`, without `seat` | `{version}`                                                           | The server sets `seat` from the token. Not seated in the game: `403 not-playing`. Engine errors: `409 {error}`.                                                     |
| `tick`      | `{}`                                                    | `{version}`                                                           | Called by every browser when the current deadline passes. Runs advance and presence only.                                                                           |
| `heartbeat` | `{}`                                                    | `{version}`                                                           | Every 5 s while the page is open. Saves only if presence changed something, so it rarely bumps `version`.                                                           |

## Presence

- Any authenticated request sets the caller's `last_seen = now()`. If the caller is seated in a running game and their seat is away, the same request applies `setAway(false)`.
- Any request that loads a running game marks away (`setAway(true)`) every seated player whose seat isn't away and whose `last_seen` is more than 20 s old. A phone that sleeps for 20 s becomes a bot until it comes back.
- With no game running, anyone not seen for 2 minutes is deleted (then promotions run), so a closed tab doesn't hold a seat or a nickname forever.
- If nobody is in the room, nothing advances; the next request replays every missed deadline with `advance`.

## Starting and ending games

`start` deletes `left` rows, then calls `newGame(seatIds, seed, now)` with the seated ids in `seat_order`, increments `game_number`, and saves. The seed is 16 bytes from `crypto.getRandomValues` read as four 32-bit words (`newGame`'s seed format); it is never sent to a browser.

When a save leaves the game in phase `over`, the same transaction deletes `left` rows and promotes: `waiting` first, then `watching`, each in `joined_at` order, to `seated` with a new `seat_order` until 8 are seated. Seated players keep their seats and order for the next game, so "play again" is just the host pressing `start`. The finished game stays on the room until then.
