import { useSyncExternalStore } from 'react'
import { FindingSeat } from './join/FindingSeat.tsx'
import { JoinScreen } from './join/JoinScreen.tsx'
import type { RoomView } from './live/index.js'
import { Lobby } from './lobby/Lobby.tsx'
import { TableScreen } from './play/TableScreen.tsx'
import { RoomProvider } from './room/RoomProvider.tsx'
import { useRoom } from './room/context.ts'
import type { RoomDeps } from './room/context.ts'
import { LobbyV2 } from './v2/LobbyV2.tsx'
import { useV2 } from './v2/version.ts'

function Screen() {
  const { view, tokens } = useRoom()
  const LobbyScreen = useV2() ? LobbyV2 : Lobby
  const token = useSyncExternalStore(tokens.listen, tokens.get)
  if (!token) return <JoinScreen />
  // A saved token: the next view says whose it is, or a 401 clears it and the join screen returns.
  if (!view?.you) return <FindingSeat />
  // A finished game stays on the table with its result while one of its players is still here.
  // A fresh screen each game, so nothing marked in one game carries into the next.
  if (view.game && (view.game.phase.kind !== 'over' || anyPlayerStayed(view, view.game))) {
    return <TableScreen key={view.room.gameNumber} view={view} you={view.you} game={view.game} />
  }
  return <LobbyScreen view={view} you={view.you} />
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
