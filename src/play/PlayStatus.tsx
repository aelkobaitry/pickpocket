import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { PlayerView } from '../game/index.js'
import { cardLook, plural } from '../table/index.ts'
import { ChoicePanel } from './ChoicePanel.tsx'
import type { AlibiControls } from './useAlibi.ts'
import type { ChoiceControls } from './useChoice.ts'
import type { PlayControls } from './usePlay.ts'
import { PlayPrompt as PlayPromptV2 } from '../v2/PlayPrompt.tsx'
import { TurnStatus } from '../v2/TurnStatus.tsx'
import { useV2 } from '../v2/version.ts'
import { WindowPanel } from './WindowPanel.tsx'
import { resultSummary } from './overText.ts'
import {
  CANCEL_NAME,
  COUNTER_NAME,
  DOUBLE_NAME,
  aimText,
  choiceSummary,
  waitingText,
  windowSummary,
} from './playText.ts'

interface PlayStatusProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
  play: PlayControls
  alibi?: AlibiControls
  // Left out for a watcher, who never has cards to pick.
  choice?: ChoiceControls
  // What shows once the game is over, in place of the waiting line.
  over?: ReactNode
  now: () => number
  // Whose turn it is, which v2 shows large here instead of in the header and over your hand.
  title?: string
}

export function PlayStatus({
  game,
  names,
  play,
  alibi,
  choice,
  over,
  now,
  title = '',
}: PlayStatusProps) {
  const v2 = useV2()
  const Prompt = v2 ? PlayPromptV2 : PlayPrompt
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
  else if (game.phase.kind === 'over') announce = resultSummary(game, names)?.headline ?? ''
  const yourTurn = game.turn.seat === game.you
  // The title already says it is your turn.
  const text = waitingText(game, names)
  const said = v2 ? text.replace(/^Your turn: play a card\.\s*/, '') : text
  const waiting = (
    <p className="play-waiting" data-your-turn={yourTurn || undefined}>
      {sending ? 'Playing…' : said}
      {!sending && game.phase.kind === 'play' && yourTurn && (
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
        <Prompt game={game} names={names} play={play} prompt={prompt} now={now} />
      ) : game.phase.kind === 'window' ? (
        <WindowPanel game={game} names={names} now={now} alibi={alibi} />
      ) : game.phase.kind === 'choice' ? (
        <ChoicePanel game={game} names={names} now={now} choice={choice} />
      ) : game.phase.kind === 'over' ? (
        over
      ) : v2 ? (
        <TurnStatus title={title} phase={game.phase} yourTurn={yourTurn} now={now}>
          {waiting}
        </TurnStatus>
      ) : (
        waiting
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

function PlayPrompt({
  game,
  names,
  play,
  prompt,
}: PlayStatusProps & { prompt: NonNullable<PlayControls['prompt']> }) {
  const first = useRef<HTMLButtonElement>(null)
  const { cardId } = prompt
  const card = cardLook(prompt.cardKind).name
  const paired = prompt.kind !== 'pair' && prompt.with !== undefined ? prompt.with : undefined
  const played = paired === undefined ? card : `${card} with ${DOUBLE_NAME}`
  const aimed = prompt.kind === 'pick' ? prompt.first : undefined

  useEffect(() => {
    first.current?.focus()
  }, [cardId, aimed])

  function cancel() {
    play.cancel()
    const cards = document.querySelectorAll<HTMLElement>('.player-hand [data-card-id]')
    ;[...cards].find((el) => el.dataset.cardId === cardId)?.focus()
  }

  const heading =
    prompt.kind === 'pair'
      ? `${card}: pick a card from your hand to play with it.`
      : prompt.kind === 'pick'
        ? `${played}${aimed === undefined ? '' : ` at ${names[aimed] ?? 'Player'}`}: ${aimText(prompt.cardKind, aimed)}.`
        : `Nobody can be targeted with ${played} now.`
  return (
    <div
      className="play-prompt"
      role="group"
      aria-labelledby="play-prompt-heading"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !play.sending) cancel()
      }}
    >
      <p id="play-prompt-heading" className="play-prompt-heading">
        {heading}
        {prompt.kind === 'no-target' && ' You can still play it, but nothing happens.'}
      </p>
      <div className="play-prompt-buttons">
        {prompt.kind === 'pair' ? null : prompt.kind === 'pick' ? (
          prompt.targets.map((id, i) => {
            const seat = game.seats.find((s) => s.id === id)
            const name = names[id] ?? 'Player'
            return (
              <button
                key={id}
                ref={i === 0 ? first : undefined}
                type="button"
                className="button button-small button-primary"
                data-target-id={id}
                aria-label={`${name}, ${plural(seat?.cardCount ?? 0)}`}
                disabled={play.sending}
                onClick={() => play.target(cardId, id, paired)}
              >
                {name}
                <span className="play-target-count" aria-hidden="true">
                  {seat?.cardCount ?? 0}
                </span>
              </button>
            )
          })
        ) : (
          <button
            ref={first}
            type="button"
            className="button button-small button-primary"
            disabled={play.sending}
            onClick={() => play.target(cardId, undefined, paired)}
          >
            Play anyway
          </button>
        )}
        <button
          ref={prompt.kind === 'pair' ? first : undefined}
          type="button"
          className="button button-small"
          disabled={play.sending}
          onClick={cancel}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}
