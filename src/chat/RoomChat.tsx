import { useSyncExternalStore } from 'react'
import type { LogLine } from '../play/playText.ts'
import { useRoom } from '../room/context.ts'
import { ChatFeed } from './ChatFeed.tsx'

const NO_LINES: LogLine[] = []

// The chat of the room you are in, with the lines of its game while there is one.
export function RoomChat({ newest = NO_LINES }: { newest?: readonly LogLine[] }) {
  const { chat, view } = useRoom()
  const said = useSyncExternalStore(chat.listen, chat.getState)
  if (!view) return null
  return (
    <ChatFeed
      newest={newest}
      said={said}
      game={view.room.gameNumber}
      you={view.you.id}
      draft={chat.draft()}
      onDraft={chat.setDraft}
      onSay={chat.say}
    />
  )
}
