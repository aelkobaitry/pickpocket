import { useState } from 'react'
import { ApiError } from '../live/index.js'
import type { RoomView } from '../live/index.js'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useRoom } from '../room/context.ts'
import { countsText, describeLobby, startErrorText, youText } from './lobbyText.ts'
import type { LobbySummary } from './lobbyText.ts'
import { useLeave } from './useLeave.ts'

type You = NonNullable<RoomView['you']>

export function Lobby({ view, you }: { view: RoomView; you: You }) {
  const { api } = useRoom()
  const lobby = describeLobby(view, you)
  const { leaving, error: leaveError, leave } = useLeave()
  const [starting, setStarting] = useState(false)
  // The version a successful start returned: Start stays pressed until a view at least that new arrives.
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const pending = starting || (startedAt !== null && view.version < startedAt)
  const busy = pending || leaving

  async function start() {
    setStarting(true)
    setStartError(null)
    try {
      const reply = await api.start()
      setStartedAt(reply.version)
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) {
        setStartError(startErrorText(caught))
      }
    }
    setStarting(false)
  }

  return (
    <main className="app-shell felt join-screen lobby">
      <header className="join-header">
        <h1>Pickpocket</h1>
        <ConnectionLine />
      </header>
      <section className="panel" aria-labelledby="lobby-heading" data-status={you.status}>
        <h2 id="lobby-heading">Lobby</h2>
        <p className="outcome">{youText(you)}</p>
        <SeatList lobby={lobby} />
        <p className="table-counts">{countsText(lobby)}</p>
      </section>
      <section className="panel lobby-actions" aria-label="Start">
        {lobby.isHost ? (
          <>
            <p className="outcome">
              {lobby.canStart
                ? 'You’re the host. Start when everyone’s here.'
                : 'You’re the host. You can start once enough players sit down.'}
            </p>
            {lobby.blocker && <p id="start-blocker">{lobby.blocker}</p>}
            <button
              type="button"
              className="button button-primary"
              disabled={!lobby.canStart || busy}
              aria-describedby={lobby.blocker ? 'start-blocker' : undefined}
              onClick={start}
            >
              {pending ? 'Starting…' : 'Start the game'}
            </button>
          </>
        ) : (
          <>
            <p className="outcome">
              {lobby.host
                ? `Waiting for ${lobby.host.nickname} to start.`
                : 'Waiting for someone to take a seat.'}
            </p>
            {lobby.blocker && <p>{lobby.blocker}</p>}
          </>
        )}
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => {
            setStartError(null)
            void leave()
          }}
        >
          {leaving ? 'Leaving…' : 'Leave'}
        </button>
        <p className="form-error" role="alert">
          {startError ?? leaveError}
        </p>
      </section>
    </main>
  )
}

function SeatList({ lobby }: { lobby: LobbySummary }) {
  if (lobby.seated.length === 0) return <p>Nobody has sat down yet.</p>
  return (
    <ol className="lobby-seats" aria-label="Seated">
      {lobby.seated.map((person) => (
        <li key={person.id} data-you={person.id === lobby.you.id || undefined}>
          <span className="lobby-name">{person.nickname}</span>
          {person.id === lobby.host?.id && <span className="tag">host</span>}
          {person.id === lobby.you.id && <span className="tag">you</span>}
          {person.away && <span className="tag">away</span>}
        </li>
      ))}
    </ol>
  )
}
