import { EASE_OUT, PRESS_DOWN_MS, PRESS_HOLD_MS, PRESS_UP_MS, SPRING } from './tokens.ts'
import { prefersReducedMotion } from './useReducedMotion.ts'

// Every button but the cards and the players, which have a feel of their own.
const PLATES = [
  '.button',
  '.room-row',
  '.room-switch > button',
  '.chat-box',
  '.chat-button',
  '.chat-write > button',
  '.seat-remove',
  '.book-close',
  '.book-turn',
].join()

const DEEP_PX = 2
// A wide plate shrinks by as many px at its ends as a narrow one, not by the same share.
const SHRINK = 0.045
const SHRINK_MOST_PX = 10

// A pressed button goes down and darker under the finger and springs back. Done here and not with
// :active, which a quick tap is over too soon to show. It only draws: the press goes on as ever.
export function feelPresses(root: Document): () => void {
  function press(event: PointerEvent) {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const plate = event.target.closest<HTMLElement>(PLATES)
    if (!plate || plate.matches(':disabled, [aria-disabled="true"]')) return
    if (typeof plate.animate !== 'function' || prefersReducedMotion()) return
    const share = Math.min(SHRINK, SHRINK_MOST_PX / Math.max(1, plate.offsetWidth))
    const up = { translate: '0 0', scale: '1', filter: 'brightness(1)' }
    const down = {
      translate: `0 ${DEEP_PX}px`,
      scale: String(1 - share),
      filter: 'brightness(0.78)',
    }
    const sink = plate.animate([up, down], {
      duration: PRESS_DOWN_MS,
      easing: EASE_OUT,
      fill: 'both',
    })
    const since = performance.now()
    const release = () => {
      root.removeEventListener('pointerup', release, true)
      root.removeEventListener('pointercancel', release, true)
      const left = PRESS_HOLD_MS - (performance.now() - since)
      setTimeout(
        () => {
          sink.cancel()
          plate.animate([down, up], { duration: PRESS_UP_MS, easing: SPRING })
        },
        Math.max(0, left),
      )
    }
    root.addEventListener('pointerup', release, true)
    root.addEventListener('pointercancel', release, true)
  }
  root.addEventListener('pointerdown', press, true)
  return () => root.removeEventListener('pointerdown', press, true)
}
