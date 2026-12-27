import { useEffect, useSyncExternalStore } from 'react'
import { FindingSeat } from './join/FindingSeat.tsx'
import { InviteScreen } from './join/InviteScreen.tsx'
import { MoveQuestion } from './join/MoveQuestion.tsx'
import { RoomsScreen } from './join/RoomsScreen.tsx'
import { useRoomByCode } from './join/useRooms.ts'
import type { RoomView } from './live/index.js'
import { Lobby } from './lobby/Lobby.tsx'
import { TableScreen } from './play/TableScreen.tsx'
import { RoomProvider } from './room/RoomProvider.tsx'
import { useRoom } from './room/context.ts'
import type { RoomDeps } from './room/context.ts'
import { useOpenedLink } from './room/roomLink.ts'

type You = NonNullable<RoomView['you']>

function Screen() {
  const { view, tokens } = useRoom()
  const token = useSyncExternalStore(tokens.listen, tokens.get)
  const { code, settle } = useOpenedLink()
  const arrived = code !== null && !!view?.you && view.room.code === code
  useEffect(() => {
    if (arrived) settle()
  }, [arrived, settle])

  // Nothing is asked until the server has said what is there: your own room matters more.
  const other = useRoomByCode(view?.you && !arrived ? code : null)
  const asked = code === null ? null : other.answer

  if (!token) return code ? <InviteScreen code={code} onSeeRooms={settle} /> : <RoomsScreen />
  // A saved token: the next view says whose it is, or a 401 clears it and the room list returns.
  if (!view?.you) return <FindingSeat />
  return (
    <>
      <div className="behind" inert={asked !== null}>
        <InRoom view={view} you={view.you} />
      </div>
      {asked && (
        <MoveQuestion
          from={view.room}
          you={view.you}
          to={asked}
          onStay={settle}
          onClosed={other.refresh}
        />
      )}
    </>
  )
}

function InRoom({ view, you }: { view: RoomView; you: You }) {
  // A finished game stays on the table with its result while one of its players is still here.
  // A fresh screen each game and each room, so nothing marked in one carries into the next.
  if (view.game && (view.game.phase.kind !== 'over' || anyPlayerStayed(view, view.game))) {
    const key = `${view.room.id} ${view.room.gameNumber}`
    return <TableScreen key={key} view={view} you={you} game={view.game} />
  }
  return <Lobby key={view.room.id} view={view} you={you} />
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
