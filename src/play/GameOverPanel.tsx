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
  const result = resultSummary(game, names)
  if (!result) return null
  const next = nextGameSummary(lobby, you, game)
  return (
    <section className="over-panel" aria-labelledby="over-heading">
      <h2 id="over-heading" className="over-heading">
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
