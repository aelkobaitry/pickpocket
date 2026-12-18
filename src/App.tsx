import { RoomProvider } from './room/RoomProvider.tsx'
import { useRoom } from './room/context.ts'
import type { Connection, RoomDeps } from './room/context.ts'

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: 'Connecting to the table…',
  live: 'Connected',
  polling: 'Connected (checking every few seconds)',
}

function Shell() {
  const { view, connection } = useRoom()
  const people = view?.room.people.length ?? 0
  return (
    <main className="app-shell felt">
      <h1>Pickpocket</h1>
      <p role="status" data-connection={connection}>
        {CONNECTION_TEXT[connection]}
      </p>
      {view && (
        <p>
          {people === 1 ? '1 person' : `${people} people`} in the room. The table is being built.
        </p>
      )}
    </main>
  )
}

export default function App({ connect }: { connect?: () => RoomDeps }) {
  return (
    <RoomProvider connect={connect}>
      <Shell />
    </RoomProvider>
  )
}
