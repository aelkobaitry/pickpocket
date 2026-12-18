import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import type { PlayerView } from '../game/index.js'
import { CANCEL_NAME, clockText, windowClock, windowSummary } from './playText.ts'
import type { AlibiControls } from './useAlibi.ts'

interface WindowPanelProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
  // The server's clock, as for the turn timer.
  now: () => number
  // Left out for a watcher or a preview; a player without a cancel card has held 0.
  alibi?: AlibiControls
}

export function WindowPanel({ game, names, now, alibi }: WindowPanelProps) {
  const running = game.phase.kind === 'window'
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setTick((tick) => tick + 1), 250)
    return () => clearInterval(id)
  }, [running])

  const summary = windowSummary(game, names)
  const clock = windowClock(game.phase, now(), game.config.windowMs)
  if (!summary || !clock) return null
  const state = summary.stands ? 'stands' : 'cancelled'
  const over = clock.seconds === 0
  const held = alibi?.held ?? 0
  const s = clock.seconds === 1 ? '' : 's'
  return (
    <section
      className="window-panel"
      aria-labelledby="window-played"
      data-state={state}
      data-alibis={summary.alibis}
    >
      <div className="window-top">
        <p id="window-played" className="window-played">
          {summary.played}
        </p>
        <span className="window-timer" data-over={over || undefined}>
          <span
            role="timer"
            aria-label={`${CANCEL_NAME} countdown, ${clock.seconds} second${s} left`}
          >
            {clockText({ state: 'running', seconds: clock.seconds, urgent: false })}
          </span>
        </span>
      </div>
      <div className="window-bar" aria-hidden="true">
        <span style={{ '--left': clock.left } as CSSProperties} />
      </div>
      <p className="window-stack">
        <span className="window-badge">
          {summary.stands ? 'Stands' : 'Cancelled'}
          {summary.count && <span className="window-count"> · {summary.count}</span>}
        </span>{' '}
        {summary.stack}
      </p>
      {alibi && held > 0 && (
        <button
          type="button"
          className="button button-small button-primary window-alibi"
          aria-label={
            alibi.sending
              ? undefined
              : `Play ${CANCEL_NAME} to cancel ${summary.aim}${held > 1 ? `, you hold ${held}` : ''}`
          }
          disabled={!alibi.ready || over}
          onClick={alibi.play}
        >
          {alibi.sending ? 'Playing…' : `Play ${CANCEL_NAME}`}
          <span className="window-aim" aria-hidden="true">
            cancels {summary.aim}
            {held > 1 && ` · you hold ${held}`}
          </span>
        </button>
      )}
      {/* Spoken once per window or Alibi, only to someone who can answer it. */}
      <span className="visually-hidden" aria-live="polite">
        {held > 0 && !over ? `You can play your ${CANCEL_NAME} now to cancel ${summary.aim}.` : ''}
      </span>
    </section>
  )
}
