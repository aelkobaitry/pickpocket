# Server design (T-11 to T-14)

The server is Vercel functions in `api/` with shared code in `server/`. It owns the room, the people in it and the game; browsers only ever get their own view (`viewFor`) and a version number. Schema: `supabase/migrations/20261218000000_initial_schema.sql`.

## Tables

**`rooms`**: one row, `id = 'main'`, created by the migration. Columns: `version` (bigint, bumped by every save), `game` (the engine's `GameState` as jsonb, null before the first game), `seat_names` (jsonb object, seat id to nickname for every seat of `game`), `game_number`, `updated_at`. A check keeps `game` and `seat_names` both null or both set.

The current game lives on the room row instead of a `games` table because one row then guards everything: every write (join, leave, start, action, tick) locks and bumps the same row, so a start can't race a join and the broadcast is one number per room. v1 keeps no game history; a finished game stays in `game` (phase `over`) for the results screen until the next start replaces it. `seat_names` is written at start and lets the results screen name every seat even after people leave or are deleted.

**`people`**: one row per person in the room.

| Column       | Notes                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `id`         | uuid; also the engine seat id                                                                                           |
| `nickname`   | 1-16 characters, stored trimmed (see Nicknames); unique per room on `lower(nickname)`                                   |
| `token_hash` | SHA-256 of the browser's token, unique; null only for `left`                                                            |
| `status`     | `seated`, `waiting`, `watching` or `left`                                                                               |
| `seat_order` | from `people_seat_order_seq`, set exactly when `seated`; the lowest is the host and the order seats are dealt clockwise |
| `joined_at`  | promotion order                                                                                                         |
| `last_seen`  | updated by every authenticated request                                                                                  |

A trigger refuses a ninth `seated` row per room. The server checks first and returns a clean error; the trigger is the backstop. It locks the room row before counting, so two transactions seating an eighth player at once are serialized and the second one fails, even if a writer forgot the lock described in the request cycle.

Access: row-level security on for both tables with no policies, and `anon`, `authenticated` and `service_role` have every privilege revoked on the tables, the sequence and the trigger function (Supabase grants new public objects to them by default). The server connects as `postgres`, which owns the tables, so RLS doesn't apply to it; it never goes through the Data API. Never `force row level security`. The tables are not in the Realtime publication. `supabase/tests/01_tables.sql` fails if any table, column, sequence or function in `public` becomes reachable by those roles.

## Migrations

Migrations reach production through the Supabase GitHub integration when a PR merges to `main` (its "Deploy to production" option). `supabase/config.toml` is what lets the integration find the folder; production takes only the migrations from it, not the rest of the config. The Vercel build must not also apply migrations: no `supabase db push` or migration step in `npm run build` or a deploy hook.

`npm run test:db` applies the migrations to an empty Postgres and runs `supabase/tests/`. `04_seat_race.sql` needs the `dblink` extension (it ships with the Postgres images CI uses) and prints `skipped` without it.

## Statuses

- `seated`: at the table. While a game runs, its seats are `game.seats`; people at it are `seated` or `left`, or were deleted after the game started, so never use `people.status` to decide who is playing.
- `waiting` and `watching`: not in the running game. Someone joining mid-game is `waiting` while `seated + waiting < 8`, else `watching`. The label only tells them whether they are likely to get a seat; promotion treats both the same.
- `left`: was seated in the running game and pressed leave. The row stays so the table can show their nickname while their seat plays as a bot; the token is cleared, so it no longer works. Nickname stays reserved until the row is deleted.

Joining with no game running (none yet, or the last one is over): `seated` if fewer than 8 are seated, else `watching`.

## Authentication

`join` makes a token from 32 bytes of `crypto.getRandomValues`, base64url, returned once and kept in the browser's `localStorage`. Only `sha256(token)` (32 bytes) is stored. Every other endpoint needs `Authorization: Bearer <token>`; the server hashes it and looks up `people.token_hash`. Unknown token: `401 {error: 'unknown-token'}` and the browser shows the join screen with the old nickname filled in.

## Database access

The `postgres` npm package (added in T-12) over `POSTGRES_URL`, Supabase's transaction pooler, with `prepare: false` because the pooler can't keep prepared statements. One client per function instance, created lazily in `server/db.ts`. Transactions use `sql.begin`. `SUPABASE_SECRET_KEY` is used only for the Realtime broadcast.

## Request cycle

Every request that may change the room, `GET view` included:

1. `begin`; the first statement is `select version, game, seat_names, game_number from rooms where id = 'main' for update`. Nothing touches `people` before it, not even the caller's `last_seen`, so every writer queues on this one row and none can hold a `people` row lock that another writer is waiting for.
2. Read the room's `people`; authenticate; update the caller's `last_seen`.
3. `game = advance(game, now)`, then the presence rules below, then the request's own change (`applyAction`, join, leave, start). An engine error returns `409 {error}` and saves nothing.
4. If nothing changed, commit and return the current `version`.
5. Otherwise `update rooms set game = $game, seat_names = $names, version = version + 1, updated_at = now() where id = 'main' and version = $read returning version`, then the `people` writes, then commit. Under the lock the version always matches; the compare stays as an assertion.
6. Zero rows from step 5, or SQLSTATE `40P01` (deadlock) or `40001` (serialization failure) anywhere: roll back and rerun from step 1, up to 3 retries, then `503 {error: 'busy'}`. Steps 2-4 are pure given the rows and `now`, so a rerun is safe.
7. After commit, broadcast the new version (see Realtime).

A `last_seen` update alone doesn't bump `version`; nobody else's view depends on it.

## Realtime

`room:main` is a public Realtime channel; the only message on it is event `version` with payload `{version}`.

- Server: after a commit that bumped `version`, `POST <SUPABASE_URL>/realtime/v1/api/broadcast` with header `apikey: <SUPABASE_SECRET_KEY>` and body `{"messages": [{"topic": "room:main", "event": "version", "payload": {"version": 42}, "private": false}]}`. A failed broadcast is logged, not retried.
- Browser: subscribes to `room:main` with the publishable key and no `private` config. The project's Realtime setting "Allow public access" must stay on, or public channels stop working.
- Anyone holding the publishable key can send on a public channel, so a broadcast is only a hint. On one, the browser refetches `view` if `payload.version` is greater than the `version` of the last view it got, debounced so a burst causes one fetch. It never stores the broadcast number; the only version it keeps is the one a view response returned. Browsers also poll `view` every 15 s.

## Endpoints

All `POST` with JSON bodies except `view`. Every response that changes nothing still returns `version`. Times are ms since the epoch; `serverNow` lets a browser correct its clock for countdowns.

| Endpoint    | Body                                                    | Response                                                                         | Notes                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `join`      | `{nickname}`                                            | `{token, you: {id, status}, version}`                                            | No auth. See Nicknames. At most 50 people rows per room, any status: `409 room-full`.                                                                                                                                                                  |
| `leave`     | `{}`                                                    | `{version}`                                                                      | No game running: row deleted, then promotions. Has a seat in a running game: `left`, token cleared, `setAway(true)`. Otherwise: row deleted.                                                                                                           |
| `GET view`  | none                                                    | `{version, serverNow, room: {people, hostId, gameNumber, seatNames}, you, game}` | `Cache-Control: no-store`. `people`: `{id, nickname, status, isHost, away}` in seat order then join order. `seatNames` is `rooms.seat_names` (null before the first game). `game` is `viewFor(game, seat)` or null. Advances and saves like any write. |
| `start`     | `{}`                                                    | `{version}`                                                                      | Host only (`403 not-host`); no running game (`409 game-running`); 3-8 seated (`409 not-enough-players`).                                                                                                                                               |
| `action`    | `{action}`: `play`, `alibi` or `choose`, without `seat` | `{version}`                                                                      | The server sets `seat` from the token. No seat in a running game: `403 not-playing`. Engine errors: `409 {error}`.                                                                                                                                     |
| `tick`      | `{}`                                                    | `{version}`                                                                      | Called by every browser when the current deadline passes. Runs advance and presence only.                                                                                                                                                              |
| `heartbeat` | `{}`                                                    | `{version}`                                                                      | Every 5 s while the page is open. Saves only if presence changed something, so it rarely bumps `version`.                                                                                                                                              |

**The caller's seat.** `seat` is the caller's `people.id` when that id is in `game.seats`, else `null`. This alone decides `viewFor(game, seat)`, the `not-playing` check and the caller's `setAway`. `viewFor` throws for an id that isn't at the table, so waiting, watching and newly promoted people get `viewFor(game, null)`.

**Nicknames.** The server normalizes to NFC, trims (`String.prototype.trim`), then requires 1-16 code points (`[...s].length`, which matches Postgres `char_length`) and no `\p{C}` characters (controls, format characters, unassigned); otherwise `400 bad-nickname`. From the insert, SQLSTATE `23514` maps to `400 bad-nickname` and `23505` to `409 nickname-taken`. The database compares nicknames case-insensitively.

## Presence

- Any authenticated request sets the caller's `last_seen = now()`. If the caller has a seat in a running game and it is away, the same request applies `setAway(false)`.
- Any request that loads a running game marks away (`setAway(true)`) every seat in `game.seats` that isn't away and whose person row is missing or was last seen more than 20 s ago. A phone that sleeps for 20 s becomes a bot until it comes back.
- With no game running (none, or phase `over`), every request first runs `delete from people where room_id = 'main' and status <> 'left' and last_seen < now() - interval '2 minutes'`, then promotions, so a closed tab doesn't hold a seat or a nickname forever. The cutoff uses the database clock.
- If nobody is in the room, nothing advances; the next request replays every missed deadline with `advance`.

## Starting and ending games

`start` deletes `left` rows, then calls `newGame(seatIds, seed, now)` with the seated ids in `seat_order`, writes `seat_names` from the same rows, increments `game_number`, and saves. The seed is 16 bytes from `crypto.getRandomValues` read as four 32-bit words (`newGame`'s seed format); it is never sent to a browser.

When a save leaves the game in phase `over`, the same transaction deletes `left` rows and promotes `waiting` and `watching` people together, in `joined_at` order, to `seated` with a new `seat_order` until 8 are seated. The same promotion runs after a leave or a stale cleanup with no game running. Seated players keep their seats and order for the next game, so "play again" is just the host pressing `start`. The finished game and its `seat_names` stay on the room until then.

## Tests still to come

T-12 adds a two-connection test of the request cycle against a real database: two writers read the same version, one saves, and the other waits on the room lock, then reruns and saves on top of it instead of overwriting it.
