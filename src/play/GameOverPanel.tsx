import { Fragment, useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { PlayerView } from '../game/index.js'
import type { RoomView } from '../live/index.js'
import type { LobbySummary } from '../lobby/lobbyText.ts'
import type { RoomPress } from '../lobby/useRoomPress.ts'
import { CatIcon } from '../room/CatIcon.tsx'
import { nextGameSummary, resultSummary } from './overText.ts'

type You = RoomView['you']

interface GameOverPanelProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
  kitties: readonly string[]
  lobby: LobbySummary
  you: You
  // Takes everyone back to the lobby, where the next game starts. The host's alone.
  back: RoomPress
}

export function GameOverPanel({ game, names, kitties, lobby, you, back }: GameOverPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  // The card or prompt that had focus may be gone; focus elsewhere, like the leave controls, stays.
  useEffect(() => {
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('.table-surface')) return
    if (button.current && !button.current.disabled) button.current.focus()
    else heading.current?.focus()
  }, [])

  const result = resultSummary(game, names)
  if (!result) return null
  const next = nextGameSummary(lobby, you, game)
  return (
    <section className="over-panel" aria-labelledby="over-heading">
      <h2 id="over-heading" ref={heading} className="over-heading" tabIndex={-1}>
        {result.headline}
      </h2>
      {result.yours && <p className="over-yours">{result.yours}</p>}
      <ol className="over-order" aria-label="Finishing order">
        {result.rows.map((row, i) => (
          <li
            key={row.key}
            style={{ '--row': i } as CSSProperties}
            data-won={row.won || undefined}
            data-you={row.you || undefined}
          >
            <span className="over-place">{row.place}</span>{' '}
            {row.seats.map((seat, i) => (
              <Fragment key={seat.id}>
                {i > 0 && (i === row.seats.length - 1 ? ' and ' : ', ')}
                <span className="over-name">
                  {kitties.includes(seat.id) && <CatIcon label="Kitty" />}
                  {seat.name}
                </span>
              </Fragment>
            ))}
          </li>
        ))}
      </ol>
      <div className="over-next" style={{ '--row': result.rows.length } as CSSProperties}>
        <p className="over-seated">{next.seated}</p>
        {next.note && <p className="over-note">{next.note}</p>}
        {lobby.isHost ? (
          <button
            ref={button}
            type="button"
            className="button button-small button-primary"
            disabled={back.pending}
            onClick={() => void back.press()}
          >
            {back.pending ? 'Going back…' : 'Back to lobby'}
          </button>
        ) : (
          <p className="over-wait">{next.wait}</p>
        )}
      </div>
      {back.error && (
        <p className="play-error" role="alert">
          {back.error}
        </p>
      )}
    </section>
  )
}
