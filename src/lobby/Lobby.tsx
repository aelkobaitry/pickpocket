import { useRef } from 'react'
import type { RoomView } from '../live/index.js'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useHowToPlay } from '../rules/useHowToPlay.tsx'
import { AddKitty } from './AddKitty.tsx'
import { RemoveKitty } from './RemoveKitty.tsx'
import { countsText, describeLobby, youText } from './lobbyText.ts'
import type { LobbySummary } from './lobbyText.ts'
import { useKitties } from './useKitties.ts'
import { useLeave } from './useLeave.ts'
import { useStart } from './useStart.ts'

type You = NonNullable<RoomView['you']>

export function Lobby({ view, you }: { view: RoomView; you: You }) {
  const lobby = describeLobby(view, you)
  const { leaving, error: leaveError, leave } = useLeave()
  const { pending, error: startError, start, clearError } = useStart(view.version)
  const kitties = useKitties(view.version)
  const add = useRef<HTMLButtonElement>(null)
  const busy = pending || leaving || kitties.pending
  const rules = useHowToPlay()

  return (
    <>
      <main className="app-shell stone join-screen lobby" inert={rules.open}>
        <header className="join-header">
          <h1>Pickpocket</h1>
          <ConnectionLine />
          {rules.button}
        </header>
        <section className="panel" aria-labelledby="lobby-heading" data-status={you.status}>
          <h2 id="lobby-heading">Lobby</h2>
          <p className="outcome">{youText(you)}</p>
          <SeatList
            lobby={lobby}
            busy={busy}
            onRemove={(id) => {
              clearError()
              void kitties.remove(id)
              add.current?.focus()
            }}
          />
          <p className="table-counts" aria-live="polite">
            {countsText(lobby)}
          </p>
        </section>
        <section className="panel lobby-actions" aria-label="Game">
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
                onClick={() => {
                  kitties.clearError()
                  void start()
                }}
              >
                {pending ? 'Starting…' : 'Start the game'}
              </button>
              <AddKitty
                ref={add}
                off={!lobby.canAddKitty || busy}
                onAdd={() => {
                  clearError()
                  void kitties.add()
                }}
              />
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
              clearError()
              kitties.clearError()
              void leave()
            }}
          >
            {leaving ? 'Leaving…' : 'Leave'}
          </button>
          <p className="form-error" role="alert">
            {startError ?? kitties.error ?? leaveError}
          </p>
        </section>
      </main>
      {rules.dialog}
    </>
  )
}

interface SeatListProps {
  lobby: LobbySummary
  busy: boolean
  onRemove: (id: string) => void
}

function SeatList({ lobby, busy, onRemove }: SeatListProps) {
  if (lobby.seated.length === 0) return <p>Nobody has sat down yet.</p>
  return (
    <ol className="lobby-seats" aria-label="Seated">
      {lobby.seated.map((person) => (
        <li key={person.id} data-you={person.id === lobby.you.id || undefined}>
          <span className="lobby-name">{person.nickname}</span>
          {person.id === lobby.host?.id && <span className="tag">host</span>}
          {person.id === lobby.you.id && <span className="tag">you</span>}
          {person.away && <span className="tag">away</span>}
          {person.kitty && <span className="tag">kitty</span>}
          {person.kitty && lobby.isHost && (
            <RemoveKitty kitty={person} disabled={busy} onRemove={onRemove} />
          )}
        </li>
      ))}
    </ol>
  )
}
