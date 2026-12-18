import { useSyncExternalStore } from 'react'
import { FindingSeat, InRoom } from './join/InRoom.tsx'
import { JoinScreen } from './join/JoinScreen.tsx'
import { RoomProvider } from './room/RoomProvider.tsx'
import { useRoom } from './room/context.ts'
import type { RoomDeps } from './room/context.ts'

function Screen() {
  const { view, tokens } = useRoom()
  const token = useSyncExternalStore(tokens.listen, tokens.get)
  if (!token) return <JoinScreen />
  if (view?.you) return <InRoom you={view.you} />
  // A saved token: the next view says whose it is, or a 401 clears it and the join screen returns.
  return <FindingSeat />
}

export default function App({ connect }: { connect?: () => RoomDeps }) {
  return (
    <RoomProvider connect={connect}>
      <Screen />
    </RoomProvider>
  )
}
