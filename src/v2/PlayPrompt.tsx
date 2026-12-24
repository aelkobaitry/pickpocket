import { useEffect, useRef } from 'react'
import type { PlayerView } from '../game/index.js'
import type { PlayControls } from '../play/usePlay.ts'
import { DOUBLE_NAME, aimText } from '../play/playText.ts'
import { TurnTimer } from '../play/TurnTimer.tsx'
import { cardLook } from '../table/index.ts'
import { StatusTitle } from './TurnStatus.tsx'
import { TARGET_ASK_ID, targetAsk } from './targetText.ts'

// Asks who a card hits. The players themselves are the buttons (Seat.tsx), so this holds only the
// question and Cancel.
export function PlayPrompt({
  game,
  names,
  play,
  prompt,
  now,
}: {
  game: PlayerView
  names: Readonly<Record<string, string>>
  play: PlayControls
  prompt: NonNullable<PlayControls['prompt']>
  now: () => number
}) {
  const button = useRef<HTMLButtonElement>(null)
  const { cardId } = prompt
  const card = cardLook(prompt.cardKind).name
  const paired = prompt.kind !== 'pair' && prompt.with !== undefined ? prompt.with : undefined
  const played = paired === undefined ? card : `${card} with ${DOUBLE_NAME}`
  const aimed = prompt.kind === 'pick' ? prompt.first : undefined
  const first = prompt.kind === 'pick' ? prompt.targets[0] : undefined
  const at = aimed === undefined ? '' : ` at ${names[aimed] ?? 'Player'}`

  useEffect(() => {
    const seats = [...document.querySelectorAll<HTMLElement>('.seat-target')]
    ;(seats.find((el) => el.dataset.targetId === first) ?? button.current)?.focus()
    // Only when the question changes, so a player who drops out doesn't move the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId, aimed])

  function cancel() {
    play.cancel()
    const cards = document.querySelectorAll<HTMLElement>('.player-hand [data-card-id]')
    ;[...cards].find((el) => el.dataset.cardId === cardId)?.focus()
  }

  // The seats sit outside this box, so Escape is heard from anywhere but another open question.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const from = event.target instanceof Element ? event.target : null
      if (event.key !== 'Escape' || play.sending) return
      if (!from?.closest('.leave-confirm, .discard-viewer')) cancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  })

  const timer = <TurnTimer phase={game.phase} yourTurn now={now} />
  const label =
    prompt.kind === 'pair'
      ? `${card}: pick a card from your hand to play with it.`
      : prompt.kind === 'pick'
        ? `${played}${at}: ${aimText(prompt.cardKind, aimed)}.`
        : `Nobody can be targeted with ${played} now.`
  return (
    <div className="play-prompt" role="group" aria-label={label} data-kind={prompt.kind}>
      {prompt.kind === 'pick' ? (
        <>
          <StatusTitle id={TARGET_ASK_ID}>
            {targetAsk(prompt.cardKind, aimed !== undefined)}
          </StatusTitle>
          <div className="status-line">
            {timer}
            <p className="play-waiting">
              {play.sending ? (
                'Playing…'
              ) : aimed === undefined ? (
                <>
                  <span className="play-hint-touch">Tap a player</span>
                  <span className="play-hint-mouse">Click a player</span>
                </>
              ) : (
                `You take from ${names[aimed] ?? 'Player'}. Pick the same player or another.`
              )}
            </p>
          </div>
        </>
      ) : prompt.kind === 'pair' ? (
        <>
          <StatusTitle>{`${card} with what?`}</StatusTitle>
          <div className="status-line">
            {timer}
            <p className="play-waiting">Pick a card from your hand.</p>
          </div>
        </>
      ) : (
        <>
          <StatusTitle>{label}</StatusTitle>
          <div className="status-line">
            {timer}
            <p className="play-waiting">You can still play it, but nothing happens.</p>
          </div>
        </>
      )}
      <div className="play-prompt-buttons">
        {prompt.kind === 'no-target' && (
          <button
            ref={button}
            type="button"
            className="button button-small button-primary"
            disabled={play.sending}
            onClick={() => play.target(cardId, undefined, paired)}
          >
            Play anyway
          </button>
        )}
        <button
          ref={prompt.kind === 'no-target' ? undefined : button}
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
