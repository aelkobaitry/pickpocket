import { useEffect, useState } from 'react'
import type { PhaseView } from '../game/index.js'
import { clockAnnouncement, clockText, turnClock } from './playText.ts'

interface TurnTimerProps {
  phase: PhaseView
  yourTurn: boolean
  // The server's clock, so a wrong clock on this device doesn't skew the countdown.
  now: () => number
}

export function TurnTimer({ phase, yourTurn, now }: TurnTimerProps) {
  const running = phase.kind === 'play'
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setTick((tick) => tick + 1), 250)
    return () => clearInterval(id)
  }, [running])

  const clock = turnClock(phase, now())
  if (clock.state === 'none') return null
  const label =
    clock.state === 'paused'
      ? 'Turn timer paused'
      : `Turn timer, ${clock.seconds} second${clock.seconds === 1 ? '' : 's'} left`
  return (
    <span
      className="turn-timer"
      data-state={clock.state}
      data-urgent={clock.urgent || undefined}
      data-yours={yourTurn || undefined}
    >
      <span role="timer" aria-label={label}>
        {clockText(clock)}
      </span>
      <span className="visually-hidden" aria-live="polite">
        {clockAnnouncement(clock, yourTurn)}
      </span>
    </span>
  )
}
