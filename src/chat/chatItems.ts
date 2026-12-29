import type { Sending, ShownMessage } from '../live/index.js'
import type { LogLine } from '../play/playText.ts'

export type ChatItem =
  | { key: string; line: LogLine }
  | { key: string; message: ShownMessage; line?: undefined; sending?: undefined }
  | { key: string; sending: Sending; line?: undefined; message?: undefined }

export const entryOf = (line: LogLine | undefined) => (line ? Number(line.key) : -1)

// A message goes after what the log of its game held when it was said, and one from before this game
// goes over all of it. Both lists come oldest first.
export function chatItems(
  lines: readonly LogLine[],
  messages: readonly ShownMessage[],
  game: number,
  sending: readonly Sending[] = [],
): ChatItem[] {
  const items: ChatItem[] = []
  let next = 0
  const linesUntil = (entry: number) => {
    for (; next < lines.length && entryOf(lines[next]) < entry; next++) {
      items.push({ key: `line ${lines[next].key}`, line: lines[next] })
    }
  }
  for (const message of messages) {
    if (message.game === game) linesUntil(message.line)
    items.push({ key: message.sent ? `sent ${message.sent}` : `said ${message.n}`, message })
  }
  linesUntil(Infinity)
  // Yours on their way: the server will put them after all that is here.
  for (const one of sending) items.push({ key: `sent ${one.id}`, sending: one })
  return items
}
