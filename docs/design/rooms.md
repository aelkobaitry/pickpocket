# Rooms (T-93 to T-100, release 3)

Several games at once: a public list of rooms, and private rooms reached by a code or a link. This holds the rules, the screens with their words, the server notes and the order of the work. It was written before the build, from the code of release 2.1; [Server design](server.md) says how the server works now.

## 1. Decided by the owner

Changing any of these needs the owner's word.

1. The game opens on the room list, with the nickname, Create room and Enter code on the same screen.
2. The list is one line per room: its name, its host, seats taken, and whether a game is on.
3. Full rooms and running games stay in the list, below the open ones. You can go in to watch or wait for a seat.
4. No quick join for now.
5. A room is named after whoever made it: "Fox's room". Nobody types a name.
6. A room starts public. The host can switch it between public and private, in the lobby only.
7. A private room is not in the list. Its short code or its link gets you in.
8. A room has no other settings.
9. The host can remove someone, in the lobby only. Nobody can remove the person who made the room, even when someone else has become the host.
10. A room closes as soon as its last player leaves. Spectators take the seats of players who leave, so a room closes when no real person is left in it. Kitties don't count. If everyone just closes the tab, it closes 10 minutes later in the lobby, so a host has time to send the link, and 2 minutes later once a game has started.
11. You're in one room at a time. Reopening the game takes you back to your room.
12. At most 20 rooms are open at once, private ones included. The reason is the free plan's 200 live connections.

Seats fill as today: at once in the lobby, and when a running game ends. If every real player leaves a running game, that game is cleared and the spectators are seated in the lobby.

Unchanged: 2 to 6 players, kitties, spectators, the next player taking over as host, the game screen itself.

## 2. Defaults, not the owner's decisions

Filled in while designing. They stand unless the owner changes them, so each should stay easy to change.

- Someone the host removes can't rejoin that room, and it's gone from their list. There are no accounts, so clearing the browser gets round it.
- If the host leaves, the room keeps its name and the line under it shows the new host.
- A second "Fox's room" is "Fox's room 2".
- Nothing filters nicknames, so a rude one would show in the public list. Don't add a filter.
- Codes are five letters with no vowels (and no Y), capitals, typed in any case. Public rooms have one too.
- Everyone in the room sees the code and can copy the link.
- Open rooms are sorted fullest first; ties go to the older room. Below them, running games and full rooms.
- A wrong code and a closed room get the same message.
- A link opens a screen of its own: a nickname and one Join button.
- Opening another room's link while you're in a room asks before you leave.
- Removing a person asks first. A kitty goes at once, as today.
- Whoever made the room is protected in the seat they made it with. If they leave and join again, they are like anyone else.
- Only people in seats can be removed. The lobby doesn't list watchers by name.
- The game screen shows neither the code nor the room's name.

## 3. Screens and their words

Words in quotes are the exact text. Existing texts (nickname errors, start and kitty errors) stay as they are in `joinText.ts` and `lobbyText.ts`.

### Room list

- Phone, top to bottom: "Pickpocket", "Your nickname" and its box, "Create room" (violet) beside "Enter code", the list, then "How to play". The whole page scrolls.
- Computer: the card fan, the title, nickname, both buttons and How to play in a 384 px column on the left, the list on the right.
- Headings "Open rooms" and "Playing or full". Leave out a heading with nothing under it.
- A row: name (Almendra 21 px), "Host: Owl" under it, six small pips with the taken ones lit, "5 of 6" under them, or "Game on" while a game runs, then "Join" or "Watch". The whole row is one button at least 66 px high. Its spoken label says all of it, since the pips are decoration.
- Seats taken counts kitties, because a kitty holds a seat.
- "Join" and "Watch" follow what the server will do. A running game with a free seat still says "Watch", since you sit down when it ends.
- Pressing Join, Create room or Enter code with no nickname shows today's nickname error under the box and focuses it.
- Empty: "No public rooms yet" and "Create one and it shows up here for everyone, or enter a friend's code."
- 20 rooms: Create room turns grey and does nothing, with "20 rooms are open, and that's the most the game can hold. Join one, or try again when one closes." Joining and codes still work. The server has the last word, so the same text also answers a refused create.
- No connection: "Can't reach the rooms. Check your connection." and "Try again".
- A room can fill, start or close between two refreshes. If it's full or playing, you go in to watch. If it closed, refresh the list and say "That room just closed."
- Before the first answer: "Looking for rooms…". While a press is on its way: "Creating…" on the button, "Joining" on the row.

### Create a room

A dialog over the list. "Create a room", "It's called Fox's room.", then two choices: "Public / Anyone can find it in the list and join." (picked) and "Private / Hidden. People need the code or the link." Buttons "Cancel" and "Create room".

### Enter a code

"Enter a code", "Whoever is in the room can see it at the top of their lobby.", one wide box, "Cancel" and "Join". Wrong or closed: "No open room has the code KTRWN. Check the letters, or the room may have closed." What was typed stays. One real input, not five.

### Nickname taken

"Pick another nickname", "Someone in Heron's room is already called Fox.", the nickname box, "Cancel" and "Join". The same dialog serves the list, the code and the link.

### Opening a link

- "You're invited to **Heron's room**", "3 of 6 seats taken", nickname, "Join Heron's room", "See public rooms". If a game is on or it's full, the button says "Watch Heron's room" and the line says "A game is on" or "All 6 seats are taken".
- Closed or unknown: "This room isn't open", "It may have closed when everyone left, or the link may be missing a letter.", "See public rooms".
- Already in another room: "Leave Fox's room?", "You can be in one room at a time. Joining Heron's room gives up your seat here, and Heron's room has 3 of 6 seats taken.", "Stay here" and "Leave and join". A link to the room you're in just opens it.

### Lobby

Today's lobby with a line on top. Seats, Start the game, Add kitty, How to play and Leave don't move apart from making space for it.

- Room name; for the host a Public / Private switch, for others "Public room" or "Private room".
- "Code" and the code, then "Copy link", which turns to "Link copied" for a few seconds. If the browser refuses to copy, show the link as selectable text.
- Host, computer: "In the public list. Anyone can join." or "Hidden from the list. Only the code or link gets you in."
- Host, phone, under the count: "Anyone can join from the list" or "Hidden from the list".

### Removing someone

The × on a person's seat opens "Remove Magpie?", "Magpie goes back to the room list and can't rejoin this room. The next person watching gets the seat.", "Keep Magpie" and "Remove Magpie". Leave out the last sentence when nobody is watching. The removed person lands on the list with "The host removed you from Owl's room. You can join any other room."

### Not drawn, so take care

- A phone on its side (844x390) and 360x740 weren't drawn. `e2e/layout.spec.ts` checks both. On its side, use the computer's two columns, each scrolling if it must.
- Long names: a nickname can be 16 characters, so the longest name is like "WWWWWWWWWWWWWWWW's room 2". Cut it with an ellipsis in a row and let it take two lines in the lobby.
- With 20 rooms on a phone, How to play is a long scroll away. That is as approved.
- Dialogs behave like the game's others: focus moves in and back, Escape cancels, the page behind is inert.

## 4. Server notes

Suggestions, except where marked **must**. The builder may find something better in the code.

**Finding the room.** `people.token_hash` is unique across the whole table, so a token already says which room it's in. Calls with a token need no room id from the browser: look up the person's `room_id`, lock that room, then read its people under the lock and check the token is still there. This gives "one room at a time" and "reopening takes you back" with the one token the browser already keeps.

**Lock order.** `docs/design/server.md` has nothing touch `people` before the room lock. The lookup above is a plain read, so it takes no row lock, but its answer can be out of date by the time the lock is held. That is why the token is checked again.

**Migrations must work with the code on either side.** Vercel and Supabase start at the same time on a release, and an Instant Rollback puts release 2.2's code back on the new schema. So T-93 to T-99 only add columns with defaults, leave the `main` row alone, and keep `join` and `view` without a code or token answering for `main`. Keep `main` out of the list, out of the 20 and out of the closing rule. T-100, the last piece of release 3, removes it (see below).

**Removing `main` in release 3.** The owner wants it done before release 3. The owner accepted the two costs: a game in progress in the old room ends when the release goes live, and going back to 2.2 means putting the old room back first. T-100 therefore owes: tabs left open on 2.2 start afresh (2.2 can't reload itself, so they reach the room list once someone reloads them), the minutes in which code and database switch over leave no lasting errors, and `docs/releases.md` has a written, tested step that restores the old room for a rollback to 2.2. If it breaks something worse than those two costs, stop and ask.

**New columns** on `rooms`, roughly: `code` (unique), `name`, `is_public`, `removed` (token hashes), `maker` (a person id). `created_at` is there already.

**Closing.** Delete the room's row in the same transaction that leaves no real person in it; its people go with it by the foreign key. Tabs still holding a token get `401` and land on the list. Nobody visits a room whose tabs were all closed, so:

- the list leaves out any room with no real person seen in the last 10 minutes, or 2 once a game has started, and so does the count of 20
- creating a room deletes those rooms first
- opening such a room by code answers "not open", and a person coming back with their token after that finds it closed too

**A running game with no real player left.** Today only a game with a kitty in it is cleared when its people have left or been quiet for 2 minutes (`dropKittyGame`). Decision 10 needs that for every game, with the spectators then seated. `docs/design/server.md` says "Games without kitties are unchanged": update it.

**The cap must hold when two people create at the same moment.** Count and insert under one lock, for example an advisory lock held for the transaction. Refuse with its own error code, such as `409 too-many-rooms`.

**The list** must not load any `game`. Ask Postgres whether one is running (its phase, read inside the JSON) and how many seats it has, and use `hostId` from `server/room.ts` on the people rows, so the host shown is the host the room itself names. Never send codes of private rooms, tokens or person ids.

**Refreshing the list.** Poll about every 5 seconds while the page is visible, stop when it's hidden, fetch at once when it shows again. **Don't open a live connection on the list or the invite screen:** the 200 connections are what the cap of 20 rests on.

**Live updates.** One topic per room, `room:<id>`, using an id the browser gets from the server with its view. Leaving one room and joining another has to close the old channel and forget the old room's version: a new room starts at version 0, and `liveRoom.ts` ignores any view older than the one it shows.

**Moving between rooms.** Join the new room first, then leave the old one with the old token. If the join is refused (nickname taken, room closed), the person still has their seat.

**Functions.** The Hobby plan allows 12 functions per deployment without a framework, one per file in `api/` (Vercel's docs, read Dec 27). There are 9 today. Three more fit exactly: `create`, `rooms` (the list, or one room by its code for the invite screen) and one for what a host does (public or private, remove someone). Check with a preview deployment, and go no further without folding some together.

**The link.** `https://<site>/r/KTRWM`: a path, so it isn't an address parameter. It needs a rewrite to `index.html` in `vercel.json`, which has none today; the end-to-end server already falls back to `index.html`. Set the address back to `/` once the person is in, so a refresh opens their room and leaving doesn't invite them again. Copy the link from the site the page is on, so the test site gives test links.

**Removed people.** The row's `token_hash` moves to the room's `removed` list. A request with that token gets its own error with the room's name, so the browser can show the notice instead of just forgetting the token. The browser keeps that token aside and sends it when it joins by code, link or list, and the server refuses it for that room.

**Lighter check-ins.** Every `heartbeat` (5 s per person) and `tick` reads the whole game today. Let them read only what decides whether something is due: version, the phase and its deadline, `kittyAt`, the caller's away mark, the game's rules version, and the people flags, taken out of the JSON inside Postgres so the game never leaves the database. If anything is due, or it can't tell, run today's full path. It may only skip the full path when the full path would have changed nothing. No new column is needed for this. The estimate is about 49 to 116 hours of full tables a month on the free plan; a calculation, never measured.

**Known limits, not to solve now.** Without accounts, one person could open many rooms with a script and use up the 20. Say so in the design note.

## 5. The split

One pull request each. No flags. No new pull request merges to `main` before release 2.2 is published. After that `main` may hold rooms in steps, since the next release is release 3, but every merge still leaves a game that can be played from start to end on the test site.

| Row   | What                                       | After         | On main after it                                   |
| ----- | ------------------------------------------ | ------------- | -------------------------------------------------- |
| T-93  | The server keeps several rooms apart       | 2.2 published | Looks the same, everyone still in the one room     |
| T-94  | Create, list and close rooms on the server | T-93          | Looks the same, the new calls are there and tested |
| T-95  | Lighter check-ins                          | T-93, T-94    | Looks the same, sends less data                    |
| T-96  | The room list as the first screen          | T-94          | Public rooms work: list, create, join, watch       |
| T-97  | Codes and links                            | T-96          | You can invite a friend                            |
| T-98  | Private rooms                              | T-97          | Create dialog, the host's switch                   |
| T-99  | The host can remove a player               | T-96          | Everything in release 3 is in                      |
| T-100 | Take out the old single room               | T-93 to T-99  | Nothing to see; the last piece of release 3        |

**Two at a time:**

- **T-95 with T-96** is the safe pair. T-95 stays in `server/` (heartbeat, tick, the read path in `cycle.ts`), T-96 in `src/` and `e2e/`.
- **T-97 or T-98 with T-99** is possible. Both touch the lobby and `src/live/api.ts`, in different places: the line on top against the seats. The second to merge brings its branch up to date first.
- T-93 and T-94 go alone. Everything rests on them, and both change `cycle.ts` and `room.ts`.

The order of T-97 and T-98 matters: a private room without a code would have no way in.

## 6. Tests each row owes

All deterministic, by the owner's rule in `CLAUDE.md`: no sleeps, no retries. `clock.now` moves the game's time. `last_seen` uses the database's clock, so set the row's `last_seen` back rather than waiting 2 minutes. `chance.ts` fixes deals but leaves token bytes random; give codes their randomness as an argument, so a test can force two alike.

- **T-93:** two rooms side by side: a join, start, action and tick in one never changes the other's version, people or game. A token from room A never sees room B. Two people with the same nickname in different rooms. It needs no migration: the tables already take several rooms.
- **T-94:** the last person leaving closes the room, with and without kitties, in the lobby and mid-game. Spectators are seated when every player leaves, with and without kitties. Two creations at 19 rooms make exactly 20. Rooms quiet for 2 minutes leave the list and the count. A second "room 2", and a code that comes up twice. The list's answer holds no code of a private room and no game. It brings the new columns, so also: a database migrated from release 2.2 with a game running in `main` carries on, and release 2.2's queries still work on the new schema.
- **T-95:** a turn that ran out is still played on the next check-in. A player who left is still marked and played for. A kitty still moves. A quiet watcher is still dropped after 2 minutes and the seat filled. A player coming back is still marked back, and a hidden tab still isn't. Plus one comparison: for a set of fixed game states, the light check says "nothing due" only where the full path changes nothing. Count that `game` isn't selected when nothing is due.
- **T-96:** list, empty, 20 rooms, no connection, room closed on press, nickname missing and taken, watch a running game, leave back to the list, reopen into your room. Two browsers in two rooms. No live connection on the list. `scripts/e2e-server.ts` (reset, rig and pass name `main`) follows. Rows and headings in `layout.spec.ts` at the three phone sizes and on a computer, with 20 rooms and the longest names.
- **T-97:** right, wrong and lower-case codes, a link to an open, full, playing and closed room, a link while in another room (stay, and leave), a refused join keeping the old seat, and Copy link with the clipboard refused.
- **T-98:** a private room is never in the list, switching moves it in and out, only the host can, and not during a game.
- **T-99:** a removed person sees the notice, can't get back by list, code or link, and the next watcher gets the seat. Only the host, only in the lobby. A kitty still goes without a question.
- **T-100:** nothing names `main` any more, and the row is gone. A 2.2 tab's calls get answers its code turns into a fresh start. Either order of code and database works, and the restore step for a rollback is run by a test.

Each screen row also adds its states to `/previews/` and its phone and computer screenshots, as `CLAUDE.md` asks, and gets a look on the test site at phone and computer size after it merges.

## 7. For release 3

The notes should say what players will see, and that a game still going in the old room when it goes live ends (T-100). Check afterwards on the live game: create, list, join from a second browser, code, link, private, remove, and that a closed room leaves the list.
