# Chat

People in a room write to each other, in the lobby and during games, in the box that also shows the game's log.

## Decided by the owner

Changing any of these needs the owner's word.

1. The chat is in the lobby and in games, in the box at the bottom right, mixed with the game's own lines.
2. Players and spectators write. A spectator's message is marked "(watching)".
3. Someone who joins or reloads sees the last 100 messages, and the chat carries over from game to game in a room.
4. A message has at most 200 characters. One person sends at most 2 a second, and 10 in 10 seconds. There is no word filter.

## On the server

`server/chat.ts`, table `chat_messages` (`20261229120000_chat.sql`), endpoint `api/chat.ts`.

**Apart from the game.** A message is no move: it changes neither the room's `version` nor its row, so nobody reloads the game for it. Its lock is an advisory one for the room's chat, never the room's row, which every move waits for. That is also why `room_id` is no foreign key: checking one takes a share of the row's lock. A trigger on `rooms` deletes the messages of rooms that are gone instead, whenever a room is deleted, whatever code deletes it.

**Numbers.** Messages count from 1 in each room (`n`), so a browser can tell that it missed one. The save that adds a message drops the one 100 before it.

**Among the game's lines.** A message also keeps the room's game number and how many entries that game's log had when it was said. The box puts it after those entries, so everybody sees the same order, also after a reload.

**Who said it** comes from the token alone. The nickname is kept with the message, since people leave. The text loses what can't be seen (control characters, marks that turn text round), every gap in it becomes one space, and browsers show it as text, never as HTML.

**Too fast.** The person's own messages of the last second and the last 10 are counted under the chat's lock, so several at once can't slip through: `429 too-fast`, with `wait`, how many ms until the next one is taken. The clock is the server's (`clock.now`), so tests set it.

**Getting it to browsers without telling anyone else.** Live channels are public: whoever knows a channel's name and the publishable key can listen and send on it. A room's channel carries only a version number, which is no secret and at worst costs a fetch when forged. Messages can't go there: someone who left the room still knows its channel. So each person has a channel of their own for the chat, `chat:` and a hash made from their token's stored hash. The server tells it to that person alone, in the answer to `GET chat`, and sends each message once to every reader's channel, in one request. Nobody else can read there, and nobody can put words in someone's mouth. Someone removed gets nothing more, since their row is gone. It is one more channel on the connection a browser already has, so the free plan's 200 connections stay as they are.

**Before the table is there.** Code and migration go live at the same time, in either order. Without the table the chat is empty and sending answers `503 busy`; the game doesn't notice.

## In the browser

`src/live/liveChat.ts` holds the messages, apart from the room's view, so a message draws the chat again and nothing else. `src/chat/` shows them.

**A lost message.** The server tries a broadcast that fails once more. A browser that gets message 7 after 5 asks for what came after 5, as it does each time its channel opens and when its tab is shown again. Otherwise it asks for nothing while the channel is up. While it is down, or without Realtime, it asks every 5 seconds.

**One connection.** The room's channel and the person's own share one, since the free plan counts connections (`supabaseChannels`).

**One list.** `chatItems` puts each message after the lines its game had when it was said, and what was said before this game over all of it. What was there before you came doesn't pop up.

**Writing.** Your message shows the moment you send it, dimmed until the server has taken it, and stays the same line then (`sending`, `sent` in `liveChat.ts`). One that didn't go leaves the list and returns to the field, before what is being written by then, with the reason, which shows over the button too if the chat was closed meanwhile. When it was only the answer that got lost, the message arrives after all and leaves the field again, so nobody sends it twice. What is half written stays when the chat is closed, and when the lobby makes way for a game. With a mouse the field has the focus when the chat opens; on a phone it waits for a tap, since the keyboard would cover what you may only want to read.

**Too fast.** The field shakes once and Send turns grey, then fills with violet for as long as the server says to wait. Until then neither Send nor Enter sends anything; what is written stays. The reason shows for at least 3 seconds, and over a closed box until it is opened.

**Moving** (`useChatMotion.ts`). The box opens out of its button and closes back into it, and a new line pushes the others up. The open box can be used from its first moment, and what closes is a picture of the box, which takes no press and hides from screen readers. See `motion.md`.

**On a phone** the keyboard covers the foot of the page without making the page smaller, so the open chat rises over it by what `visualViewport` says (`useOverKeyboard`).

**Look.** Others speak on iron plates, you on wine and at the right, without your name. The game's lines run down the middle. Names of others are pink, "You" is lilac, and card titles have their rarity's colour. The owner picked this from drawings.

## Load

Measured with six browsers' live code in tests, an hour of a full table with a move every 15 seconds: 6,012 requests without chat. The chat adds 12 (each browser reads the history when it comes and once its channel is open), and one for each message: 212 at 200 messages an hour, 3.5% more. Those 200 also make about 2,600 Realtime messages, of the free plan's 2 million a month.
