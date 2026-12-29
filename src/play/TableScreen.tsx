import { useEffect, useRef, useState } from 'react'
import type { PlayerView } from '../game/index.js'
import type { RoomView } from '../live/index.js'
import { backErrorText, describeLobby } from '../lobby/lobbyText.ts'
import { useLeave } from '../lobby/useLeave.ts'
import { useRoomPress } from '../lobby/useRoomPress.ts'
import { RoomChat } from '../chat/RoomChat.tsx'
import { ConnectionLine } from '../room/ConnectionLine.tsx'
import { useRoom } from '../room/context.ts'
import { Table, seatingFor, turnText } from '../table/index.ts'
import { GameOverPanel } from './GameOverPanel.tsx'
import { PlayStatus } from './PlayStatus.tsx'
import { logLines } from './playText.ts'
import { namesOf, watchText } from './tableText.ts'
import { useAlibi } from './useAlibi.ts'
import { useArrange } from './useArrange.ts'
import { useChoice } from './useChoice.ts'
import { usePlay } from './usePlay.ts'

type You = RoomView['you']

export function TableScreen({
  view,
  you,
  game,
  opening = false,
}: {
  view: RoomView
  you: You
  game: PlayerView
  // Everyone was in the lobby until now.
  opening?: boolean
}) {
  const names = namesOf(view)
  const left = view.room.people.filter((p) => p.status === 'left').map((p) => p.id)
  const away = view.room.people.filter((p) => p.away).map((p) => p.id)
  const kitties = view.room.people.filter((p) => p.kitty).map((p) => p.id)
  const spectators = view.room.people.filter(
    (p) => p.status === 'waiting' || p.status === 'watching',
  ).length
  const playing = game.you !== null
  const play = usePlay(game)
  const { shown } = play
  const seating = seatingFor(shown, { names, left, away, kitties })
  const alibi = useAlibi(game)
  const choice = useChoice(game)
  const arranged = useArrange(shown)
  const { api, serverNow } = useRoom()
  const back = useRoomPress(view.version, api.backToLobby, backErrorText)
  const over = game.phase.kind === 'over'
  const onCard = play.onPlay ?? (alibi.ready ? alibi.onCard : undefined)
  // Whose turn it is shows once: large by the piles, or in the header while a panel takes that place.
  const said = game.phase.kind === 'play'
  const { prompt } = play
  return (
    <Table
      game={shown}
      seating={seating}
      opening={opening}
      onPlay={onCard}
      ready={playing ? alibi.answers : undefined}
      hand={arranged.hand}
      onArrange={playing && !over ? arranged.arrange : undefined}
      targets={
        prompt?.kind === 'pick'
          ? {
              ids: prompt.targets,
              busy: play.sending,
              pick: (id) => play.target(prompt.cardId, id, prompt.with),
            }
          : undefined
      }
      header={
        <>
          <div className="table-title">
            <p className="table-turn">
              <span className="table-game">Game {view.room.gameNumber}</span>{' '}
              {said ? null : turnText(game, seating)}
            </p>
            {spectators > 0 && <p className="table-spectators">Spectators: {spectators}</p>}
          </div>
          <TableConnection />
          <LeaveControl confirm={playing && !over} />
        </>
      }
      note={playing || over ? undefined : <p className="watch-note">{watchText(you)}</p>}
      status={(moving) => (
        <PlayStatus
          moving={moving}
          game={game}
          names={names}
          play={play}
          alibi={playing ? alibi : undefined}
          choice={playing ? choice : undefined}
          over={
            <GameOverPanel
              game={game}
              names={names}
              kitties={kitties}
              lobby={describeLobby(view, you)}
              you={you}
              back={back}
            />
          }
          now={serverNow}
          title={turnText(game, seating)}
        />
      )}
      chat={<RoomChat newest={logLines(game, names)} />}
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
