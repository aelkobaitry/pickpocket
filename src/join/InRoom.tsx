import { useState } from 'react'
import type { RoomView } from '../live/index.js'
import { ApiError } from '../live/index.js'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useRoom } from '../room/context.ts'
import { describeTable, leaveErrorText } from './joinText.ts'

type You = NonNullable<RoomView['you']>

function statusText(you: You, gameOn: boolean): string {
  if (you.status === 'seated') {
    return gameOn ? 'You’re playing in the current game.' : 'You have a seat at the table.'
  }
  if (you.status === 'waiting') return 'A game is on. You’ll get a seat when it ends.'
  if (you.status === 'watching') return 'You’re watching. You’ll get a seat if one frees up.'
  return 'You left the game.'
}

// Stands in for the lobby (T-18) once a browser has a place in the room.
export function InRoom({ you }: { you: You }) {
  const { view, api } = useRoom()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gameOn = view ? describeTable(view).gameOn : false

  async function leave() {
    setBusy(true)
    setError(null)
    try {
      await api.leave()
    } catch (caught) {
      // A 401 means the server had already forgotten this browser; its token is cleared.
      if (caught instanceof ApiError && caught.status === 401) return
      setError(leaveErrorText(caught))
      setBusy(false)
    }
  }

  return (
    <main className="app-shell felt join-screen">
      <header className="join-header">
        <h1>Pickpocket</h1>
        <ConnectionLine />
      </header>
      <section className="panel" aria-labelledby="in-heading" data-status={you.status}>
        <h2 id="in-heading">You’re in, {you.nickname}</h2>
        <p>{statusText(you, gameOn)}</p>
        <p className="hint">The lobby is on its way.</p>
        <button type="button" className="button" disabled={busy} onClick={leave}>
          {busy ? 'Leaving…' : 'Leave'}
        </button>
        <p className="form-error" role="alert">
          {error}
        </p>
      </section>
    </main>
  )
}

export function FindingSeat() {
  return (
    <main className="app-shell felt join-screen">
      <header className="join-header">
        <h1>Pickpocket</h1>
        <ConnectionLine />
      </header>
      <section className="panel" aria-labelledby="finding-heading" aria-busy="true">
        <h2 id="finding-heading">Finding your seat…</h2>
      </section>
    </main>
  )
}
