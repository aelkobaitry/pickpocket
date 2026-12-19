import { useEffect, useRef, useState } from 'react'
import type { PlayerView } from '../game/index.js'
import { CountdownBar } from './CountdownBar.tsx'
import { CANCEL_NAME, COUNTER_NAME, clockText, windowClock, windowSummary } from './playText.ts'
import type { AlibiControls } from './useAlibi.ts'

interface WindowPanelProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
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

  const panel = useRef<HTMLElement>(null)
  const focused = useRef(false)
  const held = alibi?.held ?? 0
  const counters = alibi?.counters ?? 0
  const shown = alibi !== undefined && held > 0
  const turnShown = alibi !== undefined && counters > 0
  useEffect(() => {
    if (shown || turnShown || !focused.current) return
    focused.current = false
    const active = document.activeElement
    if (active === null || active === document.body) panel.current?.focus()
  }, [shown, turnShown])

  const summary = windowSummary(game, names)
  const clock = windowClock(game.phase, now(), game.config.windowMs)
  if (!summary || !clock) return null
  const state = summary.state
  const over = clock.seconds === 0
  const s = clock.seconds === 1 ? '' : 's'
  return (
    <section
      ref={panel}
      tabIndex={-1}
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
      {game.phase.kind === 'window' && (
        <CountdownBar deadline={game.phase.deadline} fullMs={game.config.windowMs} now={now} />
      )}
      <p className="window-stack">
        <span className="window-badge">
          {state === 'cancelled' ? 'Cancelled' : state === 'turned' ? 'Turned' : 'Stands'}
          {summary.count && <span className="window-count"> · {summary.count}</span>}
        </span>{' '}
        {summary.stack} <span className="window-answer">{summary.answer}</span>
      </p>
      {(shown || turnShown) && (
        <div className="window-answers">
          {turnShown && (
            <button
              type="button"
              className="button button-small button-primary window-counter"
              aria-label={alibi.sending ? undefined : `Play ${COUNTER_NAME}: ${summary.turn}`}
              disabled={!alibi.ready || over}
              onClick={alibi.counter}
              onFocus={() => (focused.current = true)}
              onBlur={(event) => {
                if (event.relatedTarget !== null) focused.current = false
              }}
            >
              {alibi.sending ? 'Playing…' : `Play ${COUNTER_NAME}`}
              <span className="window-aim" aria-hidden="true">
                {summary.turn}
              </span>
            </button>
          )}
          {shown && (
            <button
              type="button"
              className={`button button-small window-alibi${turnShown ? '' : ' button-primary'}`}
              aria-label={
                alibi.sending
                  ? undefined
                  : `Play ${CANCEL_NAME} to cancel ${summary.aim}${held > 1 ? `, you hold ${held}` : ''}`
              }
              disabled={!alibi.ready || over}
              onClick={alibi.play}
              onFocus={() => (focused.current = true)}
              onBlur={(event) => {
                // Disabling or removing the focused button blurs it to nowhere; focus must then
                // still move to the panel.
                if (event.relatedTarget !== null) focused.current = false
              }}
            >
              {alibi.sending ? 'Playing…' : `Play ${CANCEL_NAME}`}
              <span className="window-aim" aria-hidden="true">
                cancels {summary.aim}
                {held > 1 && ` · you hold ${held}`}
              </span>
            </button>
          )}
        </div>
      )}
    </section>
  )
}
