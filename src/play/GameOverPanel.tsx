import { useEffect, useRef } from 'react'
import type { PlayerView } from '../game/index.js'
import type { RoomView } from '../live/index.js'
import type { LobbySummary } from '../lobby/lobbyText.ts'
import type { StartControls } from '../lobby/useStart.ts'
import { nextGameSummary, resultSummary } from './overText.ts'

type You = NonNullable<RoomView['you']>

interface GameOverPanelProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
  lobby: LobbySummary
  you: You
  start: StartControls
}

export function GameOverPanel({ game, names, lobby, you, start }: GameOverPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const again = useRef<HTMLButtonElement>(null)

  // The card or prompt that had focus may be gone; focus elsewhere, like the leave controls, stays.
  useEffect(() => {
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('.table-surface')) return
    if (again.current && !again.current.disabled) again.current.focus()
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
        {result.rows.map((row) => (
          <li key={row.key} data-won={row.won || undefined} data-you={row.you || undefined}>
            <span className="over-place">{row.place}</span> {row.names}
          </li>
        ))}
      </ol>
      <div className="over-next">
        <p className="over-seated">{next.seated}</p>
        {next.note && <p className="over-note">{next.note}</p>}
        {lobby.blocker && <p id="over-blocker">{lobby.blocker}</p>}
        {lobby.isHost ? (
          <button
            ref={again}
            type="button"
            className="button button-small button-primary"
            disabled={!lobby.canStart || start.pending}
            aria-describedby={lobby.blocker ? 'over-blocker' : undefined}
            onClick={() => void start.start()}
          >
            {start.pending ? 'Starting…' : 'Play again'}
          </button>
        ) : (
          <p className="over-wait">{next.wait}</p>
        )}
      </div>
      {start.error && (
        <p className="play-error" role="alert">
          {start.error}
        </p>
      )}
    </section>
  )
}
