import type { RoomSummary } from '../live/index.js'
import { MAX_SEATS, roomLabel, watchOnly } from './joinText.ts'

interface RoomRowsProps {
  rooms: RoomSummary[]
  // The code of the room being joined.
  joining: string | null
  // Every row waits while a room is being joined or made.
  busy: boolean
  onPick: (room: RoomSummary) => void
}

export function RoomRows({ rooms, ...row }: RoomRowsProps) {
  return (
    <>
      <RoomGroup title="Open rooms" rooms={rooms.filter((room) => !watchOnly(room))} {...row} />
      <RoomGroup title="Playing or full" rooms={rooms.filter(watchOnly)} {...row} />
    </>
  )
}

function RoomGroup({ title, rooms, joining, busy, onPick }: RoomRowsProps & { title: string }) {
  if (rooms.length === 0) return null
  return (
    <section className="room-group" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {rooms.map((room) => (
          <li key={room.code}>
            <button
              type="button"
              className="room-row"
              data-watch={watchOnly(room) || undefined}
              aria-label={roomLabel(room)}
              aria-disabled={busy || undefined}
              onClick={() => onPick(room)}
            >
              <span className="room-who">
                <b>{room.name}</b>
                <span>Host: {room.host}</span>
              </span>
              <span className="room-seats">
                <span className="room-pips">
                  {Array.from({ length: MAX_SEATS }, (_, i) => (
                    <i key={i} data-taken={i < room.seats || undefined} />
                  ))}
                </span>
                <span>{room.playing ? 'Game on' : `${room.seats} of ${MAX_SEATS}`}</span>
              </span>
              <span className="room-go">
                {joining === room.code ? 'Joining' : watchOnly(room) ? 'Watch' : 'Join'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
