import { useSyncExternalStore } from 'react'
import { FindingSeat } from './join/FindingSeat.tsx'
import { RoomsScreen } from './join/RoomsScreen.tsx'
import type { RoomView } from './live/index.js'
import { Lobby } from './lobby/Lobby.tsx'
import { TableScreen } from './play/TableScreen.tsx'
import { RoomProvider } from './room/RoomProvider.tsx'
import { useRoom } from './room/context.ts'
import type { RoomDeps } from './room/context.ts'

function Screen() {
  const { view, tokens } = useRoom()
  const token = useSyncExternalStore(tokens.listen, tokens.get)
  if (!token) return <RoomsScreen />
  // A saved token: the next view says whose it is, or a 401 clears it and the room list returns.
  if (!view?.you) return <FindingSeat />
  // A finished game stays on the table with its result while one of its players is still here.
  // A fresh screen each game and each room, so nothing marked in one carries into the next.
  if (view.game && (view.game.phase.kind !== 'over' || anyPlayerStayed(view, view.game))) {
    const key = `${view.room.id} ${view.room.gameNumber}`
    return <TableScreen key={key} view={view} you={view.you} game={view.game} />
  }
  return <Lobby key={view.room.id} view={view} you={view.you} />
}

// The server clears a finished game in the save that removes its last player; this covers an older server.
function anyPlayerStayed(view: RoomView, game: NonNullable<RoomView['game']>): boolean {
  const here = new Set(
    view.room.people.filter((p) => p.status !== 'left' && !p.kitty).map((p) => p.id),
  )
  return game.seats.some((seat) => here.has(seat.id))
}

export default function App({ connect }: { connect?: () => RoomDeps }) {
  return (
    <RoomProvider connect={connect}>
      <Screen />
    </RoomProvider>
  )
}
