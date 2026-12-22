import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { EASE_OUT, MOVE_MS } from './tokens.ts'
import { prefersReducedMotion } from './useReducedMotion.ts'

const coinOf = (root: ParentNode, seat: string) =>
  root.querySelector<HTMLElement>(`.turn-coin[data-coin-seat="${CSS.escape(seat)}"]`)

// When the turn passes, the coin slides from the last player's name to the next one's. A copy flies
// over the whole screen, since each seat's coin is drawn inside its own part of the table.
export function useCoinSlide(scope: RefObject<HTMLElement | null>, seat: string | null) {
  const last = useRef(seat)
  useLayoutEffect(() => {
    const from = last.current
    last.current = seat
    const root = scope.current
    if (!root || !from || !seat || from === seat || prefersReducedMotion()) return
    const start = coinOf(root, from)
    const end = coinOf(root, seat)
    if (!start || !end || typeof end.animate !== 'function') return
    const a = start.getBoundingClientRect()
    const b = end.getBoundingClientRect()
    if (a.width === 0 || b.width === 0) return
    const flyer = end.cloneNode(true) as HTMLElement
    flyer.removeAttribute('data-coin-seat')
    flyer.removeAttribute('data-on')
    flyer.classList.add('turn-coin-flyer')
    Object.assign(flyer.style, {
      left: `${b.left}px`,
      top: `${b.top}px`,
      width: `${b.width}px`,
      height: `${b.height}px`,
    })
    document.body.append(flyer)
    end.style.opacity = '0'
    const flight = flyer.animate(
      [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }],
      { duration: MOVE_MS, easing: EASE_OUT },
    )
    const land = () => {
      flyer.remove()
      end.style.removeProperty('opacity')
    }
    flight.onfinish = land
    return () => {
      flight.cancel()
      land()
    }
  }, [scope, seat])
}
