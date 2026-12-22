import { useReducedMotion } from './useReducedMotion.ts'

// A gold glow round the table's edge for your whole turn: one strong pulse as it starts, then a
// slow breath. It sits under everything on the table and never takes a press.
export function TurnAura({ on }: { on: boolean }) {
  const still = useReducedMotion()
  return (
    <div
      className="turn-aura"
      aria-hidden="true"
      data-on={on || undefined}
      data-still={still || undefined}
    />
  )
}
