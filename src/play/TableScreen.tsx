import { useEffect, useRef, useState } from 'react'
import type { PlayerView } from '../game/index.js'
import type { RoomView } from '../live/index.js'
import { describeLobby } from '../lobby/lobbyText.ts'
import { useLeave } from '../lobby/useLeave.ts'
import { useStart } from '../lobby/useStart.ts'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useRoom } from '../room/context.ts'
import { Table, seatingFor, turnText } from '../table/index.ts'
import { EventLog } from './EventLog.tsx'
import { GameOverPanel } from './GameOverPanel.tsx'
import { PlayStatus } from './PlayStatus.tsx'
import { TurnPill } from './TurnPill.tsx'
import { TurnTimer } from './TurnTimer.tsx'
import { logLines } from './playText.ts'
import { namesOf, watchText } from './tableText.ts'
import { useAlibi } from './useAlibi.ts'
import { useArrange } from './useArrange.ts'
import { useChoice } from './useChoice.ts'
import { usePlay } from './usePlay.ts'
import { useV2 } from '../v2/version.ts'

type You = NonNullable<RoomView['you']>

export function TableScreen({ view, you, game }: { view: RoomView; you: You; game: PlayerView }) {
  const names = namesOf(view)
  const left = view.room.people.filter((p) => p.status === 'left').map((p) => p.id)
  const away = view.room.people.filter((p) => p.away).map((p) => p.id)
  const playing = game.you !== null
  const seating = seatingFor(game, { names, left, away })
  const play = usePlay(game)
  const alibi = useAlibi(game)
  const choice = useChoice(game)
  const arranged = useArrange(game)
  const start = useStart(view.version)
  const { serverNow } = useRoom()
  const v2 = useV2()
  const over = game.phase.kind === 'over'
  const onCard = play.onPlay ?? (alibi.ready ? alibi.onCard : undefined)
  // While you have a card to play, your turn and its time sit over your hand instead.
  const pill = !v2 && playing && !!seating.turn?.you && game.phase.kind === 'play'
  // v2 says whose turn it is once, large, by the piles.
  const said = pill || (v2 && game.phase.kind === 'play')
  const { prompt } = play
  return (
    <Table
      game={game}
      seating={seating}
      onPlay={onCard}
      ready={playing ? alibi.answers : undefined}
      hand={arranged.hand}
      onArrange={playing && !over ? arranged.arrange : undefined}
      turn={
        pill ? (
          <TurnPill text={turnText(game, seating)} phase={game.phase} now={serverNow} />
        ) : undefined
      }
      targets={
        v2 && prompt?.kind === 'pick'
          ? {
              ids: prompt.targets,
              busy: play.sending,
              pick: (id) => play.target(prompt.cardId, id, prompt.with),
            }
          : undefined
      }
      header={
        <>
          <p className="table-turn">
            <span className="table-game">Game {view.room.gameNumber}</span>{' '}
            {said ? null : turnText(game, seating)}
          </p>
          {!said && (
            <TurnTimer phase={game.phase} yourTurn={seating.turn?.you ?? false} now={serverNow} />
          )}
          <TableConnection />
          <LeaveControl confirm={playing && !over} />
        </>
      }
      note={playing || over ? undefined : <p className="watch-note">{watchText(you)}</p>}
      status={
        <>
          <PlayStatus
            game={game}
            names={names}
            play={play}
            alibi={playing ? alibi : undefined}
            choice={playing ? choice : undefined}
            over={
              <GameOverPanel
                game={game}
                names={names}
                lobby={describeLobby(view, you)}
                you={you}
                start={start}
              />
            }
            now={serverNow}
            title={turnText(game, seating)}
          />
          <EventLog lines={logLines(game, names)} />
        </>
      }
    />
  )
}

// The table has no room for "Connected", so the line only shows when something is wrong.
function TableConnection() {
  const { connection } = useRoom()
  if (connection === 'live' || connection === 'polling') return null
  return (
    <div className="table-connection">
      <ConnectionLine />
    </div>
  )
}

function LeaveControl({ confirm }: { confirm: boolean }) {
  const { leaving, error, leave } = useLeave()
  const [asking, setAsking] = useState(false)
  const stay = useRef<HTMLButtonElement>(null)
  const ask = useRef<HTMLButtonElement>(null)
  const answered = useRef(false)
  // The game can end while the question is open, and then nobody's seat needs a bot.
  if (asking && !confirm) setAsking(false)

  useEffect(() => {
    if (asking) stay.current?.focus()
    else if (answered.current) ask.current?.focus()
  }, [asking])

  function close() {
    answered.current = true
    setAsking(false)
  }

  return (
    <div className="table-leave">
      {asking ? (
        <div
          className="leave-confirm"
          role="group"
          aria-labelledby="leave-question"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !leaving) close()
          }}
        >
          <span id="leave-question">Leave the game? A bot plays your seat.</span>
          <button
            type="button"
            className="button button-small button-primary"
            disabled={leaving}
            onClick={() => void leave()}
          >
            {leaving ? 'Leaving…' : 'Leave game'}
          </button>
          <button
            ref={stay}
            type="button"
            className="button button-small"
            disabled={leaving}
            onClick={close}
          >
            Stay
          </button>
        </div>
      ) : (
        <button
          ref={ask}
          type="button"
          className="button button-small"
          disabled={leaving}
          onClick={() => (confirm ? setAsking(true) : void leave())}
        >
          {leaving ? 'Leaving…' : 'Leave'}
        </button>
      )}
      {error && (
        <p className="form-error table-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
