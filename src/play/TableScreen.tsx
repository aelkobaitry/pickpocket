import { useState } from 'react'
import type { PlayerView } from '../game/index.js'
import type { RoomView } from '../live/index.js'
import { useLeave } from '../lobby/useLeave.ts'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useRoom } from '../room/context.ts'
import { Table, seatingFor, turnText } from '../table/index.ts'
import { namesOf, watchText } from './tableText.ts'

type You = NonNullable<RoomView['you']>

export function TableScreen({ view, you, game }: { view: RoomView; you: You; game: PlayerView }) {
  const names = namesOf(view)
  const left = view.room.people.filter((p) => p.status === 'left').map((p) => p.id)
  const hostId = view.room.hostId
  const playing = game.you !== null
  const turn = turnText(game, seatingFor(game, { names, hostId, left }))
  return (
    <Table
      game={game}
      names={names}
      hostId={hostId}
      left={left}
      header={
        <>
          <p className="table-turn">
            <span className="table-game">Game {view.room.gameNumber}</span> {turn}
          </p>
          <TableConnection />
          <LeaveControl confirm={playing} />
        </>
      }
      note={playing ? undefined : <p className="watch-note">{watchText(you)}</p>}
    />
  )
}

// The table has no room for "Connected", so the line only shows when something is wrong.
function TableConnection() {
  const { connection } = useRoom()
  if (connection === 'live' || connection === 'polling') return null
  return (
    <div className="table-connection">
      <ConnectionLine />
    </div>
  )
}

function LeaveControl({ confirm }: { confirm: boolean }) {
  const { leaving, error, leave } = useLeave()
  const [asking, setAsking] = useState(false)
  return (
    <div className="table-leave">
      {asking ? (
        <div className="leave-confirm" role="group" aria-labelledby="leave-question">
          <span id="leave-question">Leave the game? A bot plays your seat.</span>
          <button
            type="button"
            className="button button-small button-primary"
            disabled={leaving}
            onClick={() => void leave()}
          >
            {leaving ? 'Leaving…' : 'Leave game'}
          </button>
          <button
            type="button"
            className="button button-small"
            disabled={leaving}
            onClick={() => setAsking(false)}
          >
            Stay
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="button button-small"
          disabled={leaving}
          onClick={() => (confirm ? setAsking(true) : void leave())}
        >
          {leaving ? 'Leaving…' : 'Leave'}
        </button>
      )}
      {error && (
        <p className="form-error table-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
