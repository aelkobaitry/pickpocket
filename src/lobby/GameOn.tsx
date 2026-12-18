import type { RoomView } from '../live/index.js'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useLeave } from './useLeave.ts'

type You = NonNullable<RoomView['you']>

// Stands in for the table (T-19) and the waiting screen (T-23) while a game runs.
export function GameOn({ view, you }: { view: RoomView; you: You }) {
  const { leaving, error, leave } = useLeave()
  const playing = view.game?.you != null
  const heading = playing
    ? 'The game has started'
    : you.status === 'watching'
      ? 'Watching'
      : 'Game in progress'
  const text = playing
    ? `Game ${view.room.gameNumber} is on. The table is on its way.`
    : you.status === 'watching'
      ? 'A game is on and the next one is full. You’ll get a seat if one frees up.'
      : 'You’re in for the next one.'
  return (
    <main className="app-shell felt join-screen">
      <header className="join-header">
        <h1>Pickpocket</h1>
        <ConnectionLine />
      </header>
      <section className="panel" aria-labelledby="game-heading" data-status={you.status}>
        <h2 id="game-heading">{heading}</h2>
        <p>{text}</p>
        <button type="button" className="button" disabled={leaving} onClick={leave}>
          {leaving ? 'Leaving…' : 'Leave'}
        </button>
        <p className="form-error" role="alert">
          {error}
        </p>
      </section>
    </main>
  )
}
