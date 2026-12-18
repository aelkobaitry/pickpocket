import { useSyncExternalStore } from 'react'
import { FindingSeat } from './join/FindingSeat.tsx'
import { JoinScreen } from './join/JoinScreen.tsx'
import { describeTable } from './join/joinText.ts'
import { Lobby } from './lobby/Lobby.tsx'
import { TableScreen } from './play/TableScreen.tsx'
import { RoomProvider } from './room/RoomProvider.tsx'
import { useRoom } from './room/context.ts'
import type { RoomDeps } from './room/context.ts'

function Screen() {
  const { view, tokens } = useRoom()
  const token = useSyncExternalStore(tokens.listen, tokens.get)
  if (!token) return <JoinScreen />
  // A saved token: the next view says whose it is, or a 401 clears it and the join screen returns.
  if (!view?.you) return <FindingSeat />
  if (describeTable(view).gameOn && view.game) {
    // A fresh screen each game, so nothing marked in one game carries into the next.
    return <TableScreen key={view.room.gameNumber} view={view} you={view.you} game={view.game} />
  }
  return <Lobby view={view} you={view.you} />
}

export default function App({ connect }: { connect?: () => RoomDeps }) {
  return (
    <RoomProvider connect={connect}>
      <Screen />
    </RoomProvider>
  )
}
