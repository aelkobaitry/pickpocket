import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../live/index.js'
import { CatIcon } from '../room/CatIcon.tsx'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useHowToPlay } from '../rules/useHowToPlay.tsx'
import { useRoom } from '../room/context.ts'
import { JoinFan } from './JoinFan.tsx'
import {
  MAX_SEATS,
  NICKNAME_MAX,
  cleanNickname,
  describeTable,
  joinErrorText,
  nicknameProblem,
} from './joinText.ts'
import type { TableSummary } from './joinText.ts'

const ACTION: Record<TableSummary['outcome'], string> = {
  seated: 'Take a seat',
  waiting: 'Join the next game',
  watching: 'Watch',
}

// Only for someone who can't sit down now.
function outcomeText({ gameOn, outcome }: TableSummary): string {
  if (outcome === 'waiting') return 'A game is on. You’ll get a seat when it ends.'
  if (gameOn) {
    return 'A game is on and the next one is full. You’ll watch, and get a seat if one frees up.'
  }
  return `All ${MAX_SEATS} seats are taken. You’ll watch, and get a seat if one frees up.`
}

export function JoinScreen({ rulesOpen = false }: { rulesOpen?: boolean } = {}) {
  const { view, api, tokens } = useRoom()
  const [nickname, setNickname] = useState(() => tokens.nickname() ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const table = view ? describeTable(view) : null
  const rules = useHowToPlay(rulesOpen)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const problem = nicknameProblem(nickname)
    if (problem) {
      setError(problem)
      input.current?.focus()
      return
    }
    const chosen = cleanNickname(nickname)
    setBusy(true)
    setError(null)
    try {
      await api.join(chosen)
      tokens.setNickname(chosen)
    } catch (caught) {
      setError(joinErrorText(caught, chosen))
      setBusy(false)
      if (caught instanceof ApiError && /nickname/.test(caught.code)) input.current?.focus()
    }
  }

  return (
    <>
      <main className="app-shell stone join-screen" inert={rules.open}>
        <JoinFan />
        <header className="join-header">
          <h1>Pickpocket</h1>
          <ConnectionLine />
          {rules.button}
        </header>
        <section className="panel" aria-labelledby="table-heading">
          <h2 id="table-heading">At the table</h2>
          {table ? <TableInfo table={table} /> : <p>Checking who’s here…</p>}
        </section>
        <form className="panel join-form" onSubmit={submit} noValidate aria-busy={busy}>
          <label htmlFor="nickname">Your nickname</label>
          <input
            ref={input}
            id="nickname"
            name="nickname"
            value={nickname}
            onChange={(event) => setNickname(event.target.value)}
            readOnly={busy}
            autoComplete="nickname"
            autoCapitalize="words"
            spellCheck={false}
            enterKeyHint="go"
            aria-invalid={error !== null}
            aria-describedby="nickname-hint join-error"
          />
          <p id="nickname-hint" className="hint">
            1 to {NICKNAME_MAX} characters, different from everyone else’s here.
          </p>
          {/* The button alone offers a free seat. */}
          {table && table.outcome !== 'seated' && <p className="outcome">{outcomeText(table)}</p>}
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? 'Joining…' : ACTION[table?.outcome ?? 'seated']}
          </button>
          <p id="join-error" className="form-error" role="alert">
            {error}
          </p>
        </form>
      </main>
      {rules.dialog}
    </>
  )
}

function TableInfo({ table }: { table: TableSummary }) {
  const { gameOn, players, onlookers } = table
  return (
    <>
      {gameOn && <p>A game is on.</p>}
      {players.length > 0 ? (
        <ul className="seat-list" aria-label={gameOn ? 'Playing' : 'Seated'}>
          {players.map((person) => (
            <li key={person.id}>
              {person.kitty && <CatIcon label="Kitty" />}
              {person.nickname}
              {person.isHost && <span className="tag">host</span>}
              {person.status === 'left' ? (
                <span className="tag">left</span>
              ) : (
                person.away && <span className="tag">away</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>Nobody has sat down yet.</p>
      )}
      <p className="table-counts">
        {gameOn ? `${players.length} playing` : `${players.length} of ${MAX_SEATS} seats taken`}
        {' · '}
        {onlookers === 0 ? 'nobody watching' : `${onlookers} watching`}
      </p>
    </>
  )
}
