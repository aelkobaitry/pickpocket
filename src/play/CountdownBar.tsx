import { useState } from 'react'
import type { CSSProperties } from 'react'
import { countdown } from './playText.ts'

interface CountdownBarProps {
  deadline: number
  fullMs: number
  now: () => number
}

// Drains smoothly from what is left to empty. A new deadline starts a fresh drain; a refetch that
// keeps the deadline leaves the running one alone.
export function CountdownBar({ deadline, fullMs, now }: CountdownBarProps) {
  return (
    <div className="window-bar" aria-hidden="true">
      <Drain key={deadline} deadline={deadline} fullMs={fullMs} now={now} />
    </div>
  )
}

function Drain({ deadline, fullMs, now }: CountdownBarProps) {
  const [style] = useState(() => {
    const clock = countdown(deadline, now(), fullMs)
    return {
      '--left': clock.left,
      '--ms': `${Math.round(clock.ms)}ms`,
      '--steps': Math.max(1, clock.seconds),
    } as CSSProperties
  })
  return <span style={style} />
}
