import type { ReactNode } from 'react'
import type { PlayerView } from '../game/index.js'
import { ChoicePanel } from './ChoicePanel.tsx'
import { PlayPrompt } from './PlayPrompt.tsx'
import { TurnStatus } from './TurnStatus.tsx'
import type { AlibiControls } from './useAlibi.ts'
import type { ChoiceControls } from './useChoice.ts'
import type { PlayControls } from './usePlay.ts'
import { WindowPanel } from './WindowPanel.tsx'
import { resultSummary } from './overText.ts'
import { CANCEL_NAME, COUNTER_NAME, choiceSummary, waitingText, windowSummary } from './playText.ts'

interface PlayStatusProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
  play: PlayControls
  alibi?: AlibiControls
  // Left out for a watcher, who never has cards to pick.
  choice?: ChoiceControls
  // The last cards are still landing, and the result waits for them.
  moving?: boolean
  // What shows once the game is over, in place of the waiting line.
  over?: ReactNode
  now: () => number
  // Whose turn it is, said large.
  title?: string
}

export function PlayStatus({
  game,
  names,
  play,
  alibi,
  choice,
  moving = false,
  over,
  now,
  title = '',
}: PlayStatusProps) {
  const { prompt, sending } = play
  const error = play.error ?? alibi?.error ?? choice?.error ?? null
  const summary = alibi?.ready ? windowSummary(game, names) : null
  const aim = alibi && alibi.held > 0 ? summary?.aim : undefined
  const turn = alibi && alibi.counters > 0 ? summary?.turn : undefined
  const ask =
    choice && !choice.sent && game.phase.kind === 'choice' && game.phase.mine
      ? choiceSummary(game, names)?.ask
      : undefined
  let announce = ''
  if (turn) announce = `You can play your ${COUNTER_NAME} now: it ${turn}.`
  else if (aim) announce = `You can play your ${CANCEL_NAME} now to cancel ${aim}.`
  else if (ask) announce = `Your turn to pick. ${ask}`
  else if (game.phase.kind === 'over' && !moving)
    announce = resultSummary(game, names)?.headline ?? ''
  const yourTurn = game.turn.seat === game.you
  // The title already says it is your turn.
  const said = waitingText(game, names).replace(/^Your turn: play a card\.\s*/, '')
  const waiting = (
    <p className="play-waiting" data-your-turn={yourTurn || undefined}>
      {sending ? 'Playing…' : said}
      {/* By a second play you know how, and the button needs the room. */}
      {!sending && game.phase.kind === 'play' && yourTurn && !play.endTurn && (
        <>
          {' '}
          <span className="play-hint play-hint-touch">
            Tap a card, then tap it again to play it.
          </span>
          <span className="play-hint play-hint-mouse">Click a card to play it.</span>
        </>
      )}
      {play.endTurn && (
        <>
          {' '}
          <button
            type="button"
            className="button button-small play-end-turn"
            onClick={play.endTurn}
          >
            End turn
          </button>
        </>
      )}
    </p>
  )
  return (
    <div className="play-status">
      {prompt ? (
        <PlayPrompt game={game} names={names} play={play} prompt={prompt} now={now} />
      ) : game.phase.kind === 'window' ? (
        <WindowPanel game={game} names={names} now={now} alibi={alibi} />
      ) : game.phase.kind === 'choice' ? (
        <ChoicePanel game={game} names={names} now={now} choice={choice} />
      ) : game.phase.kind === 'over' ? (
        !moving && over
      ) : (
        <TurnStatus title={title} phase={game.phase} yourTurn={yourTurn} now={now}>
          {waiting}
        </TurnStatus>
      )}
      {/* Always mounted so it is announced when filled; only the screen it concerns fills it. */}
      <span className="visually-hidden" aria-live="polite">
        {announce}
      </span>
      {error && (
        <p className="play-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
