import { useRef } from 'react'
import type { CSSProperties } from 'react'
import type { RoomView } from '../live/index.js'
import { CatIcon } from '../room/CatIcon.tsx'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useRoom } from '../room/context.ts'
import { useHowToPlay } from '../rules/useHowToPlay.tsx'
import { AddKitty } from './AddKitty.tsx'
import { RemoveKitty } from './RemoveKitty.tsx'
import { RoomLine } from './RoomLine.tsx'
import { countsText, describeLobby, publicErrorText, startErrorText, youText } from './lobbyText.ts'
import type { LobbySummary } from './lobbyText.ts'
import { useHostChange } from './useHostChange.ts'
import { useKitties } from './useKitties.ts'
import { useLeave } from './useLeave.ts'
import { useRoomPress } from './useRoomPress.ts'
import { LOBBY_RING, hereText, lobbyPlace } from './lobbyPlaces.ts'

type You = NonNullable<RoomView['you']>

export function Lobby({ view, you }: { view: RoomView; you: You }) {
  const lobby = describeLobby(view, you)
  const { leaving, error: leaveError, leave } = useLeave()
  const { api } = useRoom()
  const {
    pending,
    error: startError,
    press: start,
    clearError,
  } = useRoomPress(view.version, api.start, startErrorText)
  const kitties = useKitties(view.version)
  const shared = useHostChange(view.version, publicErrorText)
  const add = useRef<HTMLButtonElement>(null)
  const busy = pending || leaving || kitties.pending || shared.pending
  const rules = useHowToPlay()

  // One line says what went wrong last, whatever was pressed.
  function clearErrors() {
    clearError()
    kitties.clearError()
    shared.clearError()
  }

  return (
    <>
      <main className="app-shell stone join-screen lobby lobby-round" inert={rules.open}>
        <RoomLine
          room={view.room}
          busy={busy}
          onSetPublic={
            lobby.isHost
              ? (isPublic) => {
                  clearErrors()
                  void shared.send(() => api.setPublic(isPublic))
                }
              : undefined
          }
        />
        <div className="lobby-table">
          <SeatList
            lobby={lobby}
            busy={busy}
            onRemove={(id) => {
              clearErrors()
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
                {view.room.code && (
                  <p className="lobby-about">
                    {view.room.isPublic ? 'Anyone can join from the list' : 'Hidden from the list'}
                  </p>
                )}
                {lobby.blocker && <p id="start-blocker">{lobby.blocker}</p>}
                <button
                  type="button"
                  className="button button-primary"
                  disabled={!lobby.canStart || busy}
                  aria-describedby={lobby.blocker ? 'start-blocker' : undefined}
                  onClick={() => {
                    clearErrors()
                    void start()
                  }}
                >
                  {pending ? 'Starting…' : 'Start the game'}
                </button>
                <AddKitty
                  ref={add}
                  off={!lobby.canAddKitty || busy}
                  onAdd={() => {
                    clearErrors()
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
              {startError ?? kitties.error ?? shared.error ?? leaveError}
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
              clearErrors()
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
  const places = seated.map((_, i) => lobbyPlace(i, mine))
  const free = LOBBY_RING.filter((place) => !places.includes(place))
  return (
    <ol className="lobby-seats" aria-label="Seated">
      {seated.map((person, i) => {
        const place = places[i]
        return (
          <li
            key={person.id}
            data-you={person.id === you.id || undefined}
            data-side={place in FACES || undefined}
            style={{ '--place': place } as CSSProperties}
          >
            {place !== 'you' && <SeatFan place={place} />}
            <span className="lobby-name">
              {person.kitty && <CatIcon />}
              {person.nickname}
            </span>
            {person.id === host?.id && <span className="tag">host</span>}
            {person.id === you.id && <span className="tag">you</span>}
            {person.away && <span className="tag">away</span>}
            {person.kitty && <span className="tag tag-kitty">kitty</span>}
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
