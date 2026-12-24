import { useRef } from 'react'
import type { CSSProperties } from 'react'
import type { RoomView } from '../live/index.js'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useHowToPlay } from '../rules/useHowToPlay.tsx'
import { AddKitty } from '../lobby/AddKitty.tsx'
import { RemoveKitty } from '../lobby/RemoveKitty.tsx'
import { countsText, describeLobby, youText } from '../lobby/lobbyText.ts'
import type { LobbySummary } from '../lobby/lobbyText.ts'
import { useKitties } from '../lobby/useKitties.ts'
import { useLeave } from '../lobby/useLeave.ts'
import { useStart } from '../lobby/useStart.ts'
import { LOBBY_RING, hereText, lobbyPlaces } from './lobbyPlaces.ts'

type You = NonNullable<RoomView['you']>

export function LobbyV2({ view, you }: { view: RoomView; you: You }) {
  const lobby = describeLobby(view, you)
  const { leaving, error: leaveError, leave } = useLeave()
  const { pending, error: startError, start, clearError } = useStart(view.version)
  const kitties = useKitties(view.version)
  const add = useRef<HTMLButtonElement>(null)
  const busy = pending || leaving || kitties.pending
  const rules = useHowToPlay()

  return (
    <>
      <main className="app-shell stone join-screen lobby lobby-round" inert={rules.open}>
        <div className="lobby-table">
          <SeatList
            lobby={lobby}
            busy={busy}
            onRemove={(id) => {
              clearError()
              void kitties.remove(id)
              add.current?.focus()
            }}
          />
          <section className="panel lobby-actions" aria-labelledby="lobby-heading">
            <h1 id="lobby-heading">
              <span className="visually-hidden">Lobby:</span> {hereText(lobby)}
            </h1>
            <ConnectionLine />
            {/* A seated player reads their own name at the foot of the table. */}
            <p className={you.status === 'seated' ? 'visually-hidden' : 'outcome'}>
              {youText(you)}
            </p>
            <p
              aria-live="polite"
              className={lobby.waiting + lobby.watching === 0 ? 'visually-hidden' : undefined}
            >
              {countsText(lobby)}
            </p>
            {lobby.isHost ? (
              <>
                <p>You’re the host.</p>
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
            <p className="form-error" role="alert">
              {startError ?? kitties.error ?? leaveError}
            </p>
          </section>
        </div>
        <footer className="lobby-foot">
          {rules.button}
          <button
            type="button"
            className="button button-small"
            disabled={busy}
            onClick={() => {
              clearError()
              kitties.clearError()
              void leave()
            }}
          >
            {leaving ? 'Leaving…' : 'Leave'}
          </button>
        </footer>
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
  const { seated, you, host } = lobby
  const mine = Math.max(
    0,
    seated.findIndex((person) => person.id === you.id),
  )
  const others = lobbyPlaces(seated.length - 1)
  const placeOf = (i: number) => {
    const step = (i - mine + seated.length) % seated.length
    return step === 0 ? 'you' : (others[step - 1] ?? 'up')
  }
  const free = LOBBY_RING.filter((place) => !others.includes(place))
  return (
    <ol className="lobby-seats" aria-label="Seated">
      {seated.map((person, i) => {
        const place = placeOf(i)
        return (
          <li
            key={person.id}
            data-you={person.id === you.id || undefined}
            style={{ '--place': place } as CSSProperties}
          >
            {place !== 'you' && <SeatFan place={place} />}
            <span className="lobby-name">{person.nickname}</span>
            {person.id === host?.id && <span className="tag">host</span>}
            {person.id === you.id && <span className="tag">you</span>}
            {person.away && <span className="tag">away</span>}
            {person.kitty && <span className="tag">kitty</span>}
            {person.kitty && lobby.isHost && (
              <RemoveKitty kitty={person} disabled={busy} onRemove={onRemove} />
            )}
          </li>
        )
      })}
      {free.map((place) => (
        <li
          key={place}
          className="lobby-empty"
          aria-hidden="true"
          style={{ '--place': place } as CSSProperties}
        >
          <SeatFan place={place} empty />
          Empty
        </li>
      ))}
    </ol>
  )
}

const FACES: Record<string, string> = {
  left: '90deg',
  'left-up': '90deg',
  right: '-90deg',
  'right-up': '-90deg',
}

function SeatFan({ place, empty = false }: { place: string; empty?: boolean }) {
  return (
    <span
      className="lobby-fan"
      aria-hidden="true"
      style={{ '--face': FACES[place] ?? '180deg' } as CSSProperties}
    >
      {(empty ? [0] : [-1, 0, 1]).map((i) => (
        <span
          key={i}
          className={empty ? 'card card-empty' : 'card card-back'}
          data-size="small"
          style={{ '--i': i } as CSSProperties}
        />
      ))}
    </span>
  )
}
