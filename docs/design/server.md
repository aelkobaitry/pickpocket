# Server design (T-11 to T-14)

The server is Vercel functions in `api/` with shared code in `server/`. Each `api/*.ts` file only wires a request to `server/endpoints.ts`; `server/cycle.ts` holds the read path and the locked cycle, and `server/room.ts` the pure room rules (presence, promotion, host, join, leave, start, the view). Vercel runs `api/` as Node ES modules, so relative imports in `api/`, `server/` and `src/game/` spell their `.js` extension (`tsconfig.server.json` checks this). It owns the room, the people in it and the game; browsers only ever get their own view (`viewFor`) and a version number. Schema: `supabase/migrations/20261218000000_initial_schema.sql`.

## Tables

**`rooms`**: one row, `id = 'main'`, created by the migration. Columns: `version` (bigint, bumped by every save), `game` (the engine's `GameState` as jsonb, null before the first game), `seat_names` (jsonb object, seat id to nickname for every seat of `game`), `game_number`, `updated_at`. A check keeps `game` and `seat_names` both null or both set.

The current game lives on the room row instead of a `games` table because one row then guards everything: every save (join, leave, start, action, and a tick, view or heartbeat that changes something) locks and bumps the same row, so a start can't race a join and the broadcast is one number per room. v1 keeps no game history; a finished game stays in `game` (phase `over`) for the results screen until the next start replaces it. `seat_names` is written at start and lets the results screen name every seat even after people leave or are deleted.

**`people`**: one row per person in the room.

| Column       | Notes                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`         | uuid; also the engine seat id                                                                                                                 |
| `nickname`   | 1-16 characters, stored trimmed (see Nicknames); unique per room on `lower(nickname)`                                                         |
| `token_hash` | SHA-256 of the browser's token, unique; null only for `left`                                                                                  |
| `status`     | `seated`, `waiting`, `watching` or `left`                                                                                                     |
| `seat_order` | from `people_seat_order_seq`, set exactly when `seated`; the order seats are dealt clockwise; the host is the lowest one not stale (see Host) |
| `joined_at`  | promotion order, with `id` breaking ties; defaults to `statement_timestamp()`                                                                 |
| `last_seen`  | written by the database clock (`statement_timestamp()`) on authenticated requests; see Presence                                               |

A trigger refuses a ninth `seated` row per room. The server checks first and returns a clean error; the trigger is the backstop. It locks the room row before counting, so two transactions seating an eighth player at once are serialized and the second one fails, even if a writer forgot the lock described in the request cycle.

Access: row-level security on for both tables with no policies, and `anon`, `authenticated` and `service_role` have every privilege revoked on the tables, the sequence and the trigger function (Supabase grants new public objects to them by default). The server connects as `postgres`, which owns the tables, so RLS doesn't apply to it; it never goes through the Data API. Never `force row level security`. The tables are in no publication, so Realtime can't stream their rows. `supabase/tests/01_tables.sql` fails if any table, column, sequence or function in `public` becomes reachable by those roles, or if a `public` table is added to a publication.

## Migrations

Migrations reach production through the Supabase GitHub integration when a PR merges to `main` (its "Deploy to production" option). The integration finds `supabase/migrations/` through its working-directory setting (the repo root here); `supabase/config.toml` marks that folder as a Supabase project. Never add a `[remotes]` entry for the production project to `config.toml`: with one, the rest of `config.toml` (auth, API and other settings) is pushed to production on merge, over what is set in the dashboard. The Vercel build must not also apply migrations: no `supabase db push` or migration step in `npm run build` or a deploy hook.

`npm run test:db` applies the migrations to an empty Postgres and runs `supabase/tests/`. `04_seat_race.sql` needs the `dblink` extension (it ships with the Postgres images CI uses). Without it the test prints `skipped`, unless `REQUIRE_DBLINK=1` is set, as it is in CI; then the run fails.

## Statuses

- `seated`: at the table. While a game runs, its seats are `game.seats`; people at it are `seated` or `left`, or were deleted after the game started, so never use `people.status` to decide who is playing.
- `waiting` and `watching`: not in the running game. Someone joining mid-game is `waiting` while `seated + waiting < 8`, else `watching`. The label only tells them whether they are likely to get a seat; promotion treats both the same.
- `left`: was seated in the running game and pressed leave. The row stays so the table can show their nickname while their seat plays as a bot; the token is cleared, so it no longer works. Nickname stays reserved until the row is deleted, so someone who leaves mid-game and joins again with the same nickname gets `409 nickname-taken` until that game ends. This is intended: the nickname still belongs to the seat playing as a bot.

Joining with no game running (none yet, or the last one is over): `seated` if fewer than 8 are seated, else `watching`.

## Host

The host is the `seated` row with the lowest `seat_order` among those whose 20 s flag is not set (see Presence; the caller never counts as stale in its own request). If every seated row is stale, it is the lowest `seated` row. `start` checks this rule, and the view's `hostId` and `isHost` come from it, so a host whose phone sleeps hands the start button to the next seat until they come back. Staleness doesn't bump `version`, so other browsers see a new host on their next `view` poll, not at once. The rule is the same during a game; there it only labels the table, since `start` needs no game running.

## Authentication

`join` makes a token from 32 bytes of `crypto.getRandomValues`, base64url, returned once and kept in the browser's `localStorage`. Only `sha256(token)` (32 bytes) is stored. Every other endpoint needs `Authorization: Bearer <token>`; the server hashes it and looks up `people.token_hash`. Unknown or missing token: `401 {error: 'unknown-token'}` and the browser shows the join screen with the old nickname filled in. `view` and `tick` are the exceptions: with no `Authorization` header `view` answers as a watcher would see the room (`you: null`), `tick` still runs advance and presence, and neither updates anybody's `last_seen`; a header with an unknown token is still a `401`.

## Database access

The `postgres` npm package (added in T-12) over `POSTGRES_URL`, Supabase's transaction pooler, with `prepare: false` because the pooler can't keep prepared statements. One client per function instance, created lazily in `server/db.ts`. `server/db.ts` drops every URL query parameter except the TLS and session ones postgres.js reads itself (`sslmode`, `sslrootcert`, `sslcert`, `sslkey`, `target_session_attrs`, `channel_binding`), because postgres.js sends any other one, such as the integration's `supa=...`, to the pooler as a startup parameter. Transactions use `sql.begin`. `SUPABASE_SECRET_KEY` is used only for the Realtime broadcast.

## Request cycle

Writes (`join`, `leave`, `start`, `action`) always run the locked cycle. `view`, `heartbeat` and `tick` start with the read path and take the room lock only when they have something to save, so the many polls and heartbeats don't queue on the room row.

**Read path** (`view`, `heartbeat`, `tick`):

1. One read-only repeatable-read transaction (`begin isolation level repeatable read read only`) selects the room row and the room's `people`, so both come from one snapshot. No lock is taken. The `people` select also returns, per row, `last_seen < statement_timestamp() - interval '20 seconds'` and `last_seen < statement_timestamp() - interval '2 minutes'` (see Clock). Right after it returns, `now = Date.now()`.
2. Authenticate; the caller counts as just seen. Run `game = advance(game, now)` and the presence rules in memory.
3. If that changes nothing (same game, no seat to mark away or back, no stale row to delete, nobody to promote), run `update people set last_seen = statement_timestamp() where id = $me and last_seen < statement_timestamp() - interval '5 seconds'` as its own autocommit statement and return the response built from the read (`view` builds the view from it).
4. Otherwise drop what was computed and run the locked cycle. It rereads everything under the lock, so the read path only decides whether to lock.

So only the first `tick` at a deadline saves. The others either read after that commit and find nothing to change, or were already queued on the lock and find in step 4 of the locked cycle that nothing changed, so they commit without a save.

**Locked cycle** (every write, and the read path's step 4):

1. `begin`; the first statement is `select version, game, seat_names, game_number from rooms where id = 'main' for update`. Right after it returns, `now = Date.now()`. In a transaction that takes the room lock, nothing touches `people` before this statement, not even the caller's `last_seen`, so every such transaction queues on this one row and none can hold a `people` row lock that another is waiting for.
2. Read the room's `people` with the same two staleness flags; authenticate; `update people set last_seen = statement_timestamp() where id = $me`.
3. `game = advance(game, now)`, then the presence rules below, then the request's own change (`applyAction`, join, leave, start). A refused `join`, `leave` or `start` rolls back and saves nothing. A refused `action` (`403 not-playing` or an engine error, `409 {error}`) changes nothing itself, but the attempt still saves what advance and presence changed and answers the refusal after the commit (see Actions, tick and presence).
4. If nothing changed, commit and return the current `version`.
5. Otherwise `update rooms set game = $game, seat_names = $names, version = version + 1, updated_at = now() where id = 'main' and version = $read returning version`, then the `people` writes (deletes, `left` changes, promotions, then a joiner's insert, so a seated joiner's `seat_order` comes after anyone promoted in the same save), then commit. Under the lock the version always matches; the compare stays as an assertion.
6. Zero rows from step 5, or SQLSTATE `40P01` (deadlock) or `40001` (serialization failure) anywhere: roll back and rerun from step 1, up to 3 retries, then `503 {error: 'busy'}`. Steps 2-4 are pure given the rows, the flags and `now`, so a rerun is safe.
7. After commit, broadcast the new version (see Realtime).

The read path's `last_seen` update can't deadlock with a locked transaction. It runs alone and commits at once, and it locks exactly one `people` row: it changes neither `status` nor `room_id`, so neither the seat trigger nor the foreign-key check runs. While it waits for that row it holds no lock, and once it has the row it waits for nothing, so it can't be part of a cycle; at worst a locked transaction waits one short statement for that row.

A `last_seen` update alone doesn't bump `version`; nobody else's view depends on it.

**Clock.** Two clocks, never compared with each other:

- `now`, the engine's clock for `advance`, deadlines and `serverNow`, is the function's `Date.now()`, read once per attempt right after the read path's read or the locked cycle's `select ... for update` returns, so time spent queued on the lock is not counted as past. A rerun reads it again.
- `last_seen` is written with the database's `statement_timestamp()`, in the read path's lone update and in the locked cycle alike, so the 20 s away rule and the 2-minute cleanup compare against `statement_timestamp()` in SQL (the two flags), never against `Date.now()`. Never `now()`: inside a transaction it is the transaction's start, which in the locked cycle can be before a long lock wait, so a `last_seen` written with it would be older than the request and could make someone look stale early. The `people` defaults for `last_seen` and `joined_at` use `statement_timestamp()` too, so a `join` that waited on the lock gets the time it was actually let in.

## Realtime

`room:main` is a public Realtime channel; the only message on it is event `version` with payload `{version}`.

- Server: after a commit that bumped `version`, `POST <SUPABASE_URL>/realtime/v1/api/broadcast` with header `apikey: <SUPABASE_SECRET_KEY>` and body `{"messages": [{"topic": "room:main", "event": "version", "payload": {"version": 42}, "private": false}]}`. A failed broadcast is logged, not retried.
- Browser: subscribes to `room:main` with the publishable key and no `private` config. The project's Realtime setting "Allow public access" must stay on, or public channels stop working.
- Anyone holding the publishable key can send on a public channel, so a broadcast is only a hint. On one, the browser refetches `view` if `payload.version` is greater than the `version` of the last view it got, debounced so a burst causes one fetch. It never stores the broadcast number; the only version it keeps is the one a view response returned. Ignore a view response whose version is lower than the one shown. Also refetch view when any other response (tick, heartbeat, action) returns a higher version. Browsers also poll `view` every 15 s.

## Endpoints

All `POST` with JSON bodies except `view`. Any other method: `405`. A body that isn't a JSON object (an empty body counts as `{}`): `400 {error: 'bad-request'}`. Anything unexpected is logged and answered `500 {error: 'server-error'}`; every response has `Cache-Control: no-store`. Every response that changes nothing still returns `version`. Times are ms since the epoch; `serverNow` lets a browser correct its clock for countdowns.

| Endpoint    | Body                                                    | Response                                                                         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `join`      | `{nickname}`                                            | `{token, you: {id, status}, version}`                                            | No auth. See Nicknames. At most 50 people rows per room, any status: `409 room-full`.                                                                                                                                                                                                                                                                                                                                       |
| `leave`     | `{}`                                                    | `{version}`                                                                      | No game running: row deleted, then promotions. Has a seat in a running game: status `left`, `token_hash` and `seat_order` cleared, `setAway(true)`. Otherwise: row deleted.                                                                                                                                                                                                                                                 |
| `GET view`  | none                                                    | `{version, serverNow, room: {people, hostId, gameNumber, seatNames}, you, game}` | `Cache-Control: no-store`. `people`: `{id, nickname, status, isHost, away}`: players of the current game in `game.seats` order (`left` rows included), then everyone else by join order. `seatNames` is `rooms.seat_names` (null before the first game). `you` is `{id, nickname, status}`, or null with no token. `game` is `viewFor(game, seat)` or null. Read path; saves only if advance or presence changes something. |
| `start`     | `{}`                                                    | `{version}`                                                                      | Host only, by the rule in Host (`403 not-host`); no running game (`409 game-running`); 3-8 seated (`409 not-enough-players`).                                                                                                                                                                                                                                                                                               |
| `action`    | `{action}`: `play`, `alibi` or `choose`, without `seat` | `{version}`                                                                      | The server sets `seat` from the token. See Actions, tick and presence.                                                                                                                                                                                                                                                                                                                                                      |
| `tick`      | `{}`                                                    | `{version}`                                                                      | Called by every browser about 250 ms after the current deadline. If the returned version is unchanged and the shown deadline has passed, call it once more about 1 s later. Read path; runs advance and presence only. Token optional, as for `view`.                                                                                                                                                                       |
| `heartbeat` | `{}`                                                    | `{version}`                                                                      | Every 5 s while the page is open. Read path; saves only if presence changes something, so it rarely bumps `version`.                                                                                                                                                                                                                                                                                                        |

**The caller's seat.** `seat` is the caller's `people.id` when that id is in `game.seats`, else `null`. This alone decides `viewFor(game, seat)`, the `not-playing` check and the caller's `setAway`. `viewFor` throws for an id that isn't at the table, so waiting, watching and newly promoted people get `viewFor(game, null)`.

**Nicknames.** The server normalizes to NFC, trims (`String.prototype.trim`), then requires 1-16 code points (`[...s].length`, which matches Postgres `char_length`) and no `\p{C}` characters (controls, format characters, unassigned); otherwise `400 bad-nickname`. From the insert, SQLSTATE `23514` maps to `400 bad-nickname` only when the constraint is `people_nickname_length`, and `23505` to `409 nickname-taken` only when it is `people_nickname_unique`; any other error is a `500`. The database compares nicknames case-insensitively.

## Presence

- Any authenticated request sets the caller's `last_seen` to the database's `statement_timestamp()` (the read path skips this when the stored value is under 5 s old). If the caller has a seat in a running game and it is away, the same request applies `setAway(false)`, right after `advance` and before any other seat is marked away: a choice that waits on the caller and on a seat being marked away must not finish (picking for the caller at random) on that mark. The caller never counts as stale in its own request, for either rule below.
- Any request that loads a running game marks away (`setAway(true)`) every seat in `game.seats` that isn't away and whose person row is missing or has its 20 s flag set. A phone that sleeps for 20 s becomes a bot until it comes back.
- Every request deletes rows with the 2-minute flag set that are `waiting` or `watching`, whether or not a game is running, so a closed tab doesn't hold a nickname or a place in the queue. Stale `seated` rows are deleted only with no game running (none, or phase `over`); in a running game the away rule covers them. `left` rows are never deleted for staleness; they go when the game ends. With no game running, promotions follow the deletes.
- If nobody is in the room, nothing advances; the next request replays every missed deadline with `advance`.

## Starting and ending games

`start` deletes `left` rows, then calls `newGame(seatIds, seed, now)` with the seated ids in `seat_order`, writes `seat_names` from the same rows, increments `game_number`, and saves. The seed is 16 bytes from `crypto.getRandomValues` read as four 32-bit words (`newGame`'s seed format); it is never sent to a browser.

When a save leaves the game in phase `over`, the same transaction deletes `left` rows and `seated` rows with the 2-minute flag set (never the caller), then promotes `waiting` and `watching` people together, in `(joined_at, id)` order, to `seated` with a new `seat_order` until 8 are seated. The same promotion runs after a leave or a stale cleanup with no game running. Promotion updates one row at a time in that order, `update people set status = 'seated', seat_order = nextval('people_seat_order_seq') where id = $id`, so seat order follows join order; one multi-row update would call `nextval` in no guaranteed order. Seated players keep their seats and order for the next game, so "play again" is just the host pressing `start`. The finished game and its `seat_names` stay on the room until then.

## Actions, tick and presence (T-13)

**`action`.** Body `{action}`, one of:

- `{type: 'play', cardId, target?}`
- `{type: 'alibi', cardId}`
- `{type: 'choose', cardIds}`

`cardId` and `target` are non-empty strings of at most 64 characters, `cardIds` an array of at most 16 such strings. Anything else (no `action`, another `type` such as `setAway`, a wrong field type) is `400 bad-request`, checked before the database is touched. Other fields are dropped, `seat` included: the server builds the engine action from the listed fields and sets `seat` to the caller's id. The token is required.

It runs the locked cycle. After advance and presence (so a caller marked away is already back, marked before any other seat went away), the caller's seat is looked up as in The caller's seat: no game, or the caller not in `game.seats`, is `403 not-playing`. Otherwise `applyAction(game, {...action, seat}, now)` decides; its error is answered `409 {error}` with the engine's code (`wrong-phase`, `not-your-turn`, `card-not-in-hand`, `game-over` for a finished game, and so on). A refused action still commits what advance and presence changed in that attempt (the caller's `last_seen`, the caller marked back, a passed deadline settled), and the refusal is answered after the commit; the action itself changes nothing. A request from the player marks them back even when its card arrives too late.

**Version check.** Every action runs under the room lock and saves with `where version = $read`, so two actions can never both be judged against the same state. The second of two racing actions is judged against the state the first saved and gets the engine's error for it (two plays for one turn: the second gets `409 wrong-phase`, since the first opened a window). The browser sends no version of its own: presence, joins and ticks bump `version` too, so a client-side check would refuse actions that are still legal, and the engine already refuses every one that isn't.

**`tick`.** Read path, token optional (see Authentication), no body. It runs `advance(game, now)` and the presence rules; if they change nothing it saves nothing, doesn't bump `version`, and returns the version it read. Otherwise the locked cycle reruns both on the locked rows and saves once. Only the first tick at a deadline saves: a tick that reads after that commit finds the next deadline still ahead, and a tick queued on the lock finds nothing changed under it (step 4) and commits without a save. Ticks before the deadline change nothing. It returns `{version}`; the browser refetches `view` when that is higher than the one shown.

**Presence on every request.** As in Presence: every authenticated request (`view`, `heartbeat`, `tick`, `action`, `leave`, `start`) writes the caller's `last_seen` and, if the caller has an away seat in a running game, applies `setAway(false)` right after `advance`, before presence marks any other seat away (see Presence). The 20 s and 2-minute flags come from SQL (`statement_timestamp()`), never from `now`, and the caller's own row never counts as stale in its own request. Read paths take the lock only when presence or advance has something to save. A `leave` from a seat in a running game sets `left` and `setAway(true)`; its seat plays on as a bot and the game goes on.

**Bots.** An away seat is a bot, and the engine alone plays it; the server never sends an action for one. `advance` plays a random card at a random legal target when a `play` deadline passes, fills missing picks when a `choice` deadline passes, and never plays an Alibi for anyone. The engine makes those deadlines short: a `play` phase that opens for an away seat, and a `choice` phase whose open choosers are all away, last `botDelayMs` (1.5 s); `setAway(true)` on the turn seat pulls its running deadline in to `min(deadline, now + botDelayMs)`, and on the last open chooser finishes the choice at once. Windows always run the full `windowMs`. Coming back never changes the running deadline, so a player marked back during their own shortened turn may have only what is left of the 1.5 s; their next phase gets full length. The server's only part is to call `advance` on every request and save when it changes the game; a bot's move happens at the first `tick`, `view`, `heartbeat` or `action` after its deadline, normally the ticks browsers send 250 ms after it. With nobody in the room, no request comes, and the next one replays every missed deadline.

**When a request ends the game.** Advance (in any request), an action (a last pick, or an advance inside it), or `setAway` (finishing a choice) can leave the game in phase `over`. Every locked attempt runs the end-of-game settle after the request's own change, and the read path runs it with presence, so the same save that writes phase `over` also deletes `left` rows and 2-minute-stale `seated` rows (not 20 s ones, and never the caller), then promotes `waiting` and `watching` people in `(joined_at, id)` order up to 8 seated, as in Starting and ending games. The finished game and `seat_names` stay for the results screen.

**Clock in tests.** `server/cycle.ts` reads the engine clock through `clock.now`, which is `Date.now` in production and is read at the two places named in Clock. Integration tests replace it to move game time without sleeping; the database clock behind the presence flags is unaffected, so tests move it by rewriting `last_seen`.

## For T-12 to check

- Done in T-12: postgres.js does send unknown URL parameters as startup parameters, so `server/db.ts` strips them (see Database access).
- In a tab hidden for a long time (Page Visibility API), pause the `view` poll but keep the heartbeat, so a hidden tab doesn't lose its seat or its place in the queue; when it is shown again, fetch `view` at once and resume the poll.

## Tests

`server/*.test.ts` unit-test the pure parts (nicknames, tokens, the host rule, promotion, presence, join, leave, start, the view). `server/integration/` runs the endpoints against a real Postgres when `DATABASE_URL` is set (`npm run test:server`, run in CI after `test:db`); each file creates its own database and applies the migrations. Besides the endpoint flows it checks: concurrent joins at 7 seated give exactly 8 seated; two concurrent starts give one game; a writer queued on the room lock while another transaction saves then saves on top of it (version +2, both changes kept) instead of overwriting it; a read-path `last_seen` update that waits on a locked transaction holding that row finishes once it commits; a `40001` reruns the cycle and four `40P01`s in a row answer `503 busy`. `server/integration/game.test.ts` drives game time through the `clock.now` seam and checks: a 3-player game played through `action` and `tick` to the end, with a mid-game joiner promoted in the save that ends it; two racing plays for one turn (one applies, the other `409 wrong-phase`); bad bodies, `not-playing` and engine errors; a tick before the deadline saving nothing and racing ticks after it saving once; a seat stale for 20 s marked away, played as a bot at its `botDelayMs` deadline, and marked back by its own heartbeat or action (a refused one too); a leave mid-game; and a tick that ends the game deleting `left` and 2-minute-stale seated rows and promoting in join order up to 8 in the same save.
