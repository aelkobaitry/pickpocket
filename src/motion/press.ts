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
  // Ends what still plays on a button that is on its way back up.
  const rising = new WeakMap<Element, () => void>()

  function press(event: PointerEvent) {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const plate = event.target.closest<HTMLElement>(PLATES)
    if (!plate || plate.matches(':disabled, [aria-disabled="true"]')) return
    if (typeof plate.animate !== 'function' || prefersReducedMotion()) return
    rising.get(plate)?.()
    const box = plate.getBoundingClientRect()
    const share = Math.min(SHRINK, SHRINK_MOST_PX / Math.max(1, box.width))
    // Let go of outside the button, a mouse presses nothing, so what is under it stays under it: the
    // button shrinks towards it, and goes down no further than it is from the top.
    const mouse = event.pointerType === 'mouse'
    const [x, y] = [event.clientX - box.left, event.clientY - box.top]
    const transformOrigin = mouse ? `${x}px ${y}px` : '50% 50%'
    const deep = mouse ? Math.max(0, Math.min(DEEP_PX, y - 1)) : DEEP_PX
    const up = { translate: '0 0', scale: '1', filter: 'brightness(1)', transformOrigin }
    const down = {
      translate: `0 ${deep}px`,
      scale: String(1 - share),
      filter: 'brightness(0.78)',
      transformOrigin,
    }
    const sink = plate.animate([up, down], {
      duration: PRESS_DOWN_MS,
      easing: EASE_OUT,
      fill: 'both',
    })
    const since = performance.now()
    const release = ({ pointerId }: PointerEvent) => {
      if (pointerId !== event.pointerId) return
      root.removeEventListener('pointerup', release, true)
      root.removeEventListener('pointercancel', release, true)
      // Until its delay is over the way down goes on under it.
      const rise = plate.animate([down, up], {
        duration: PRESS_UP_MS,
        delay: Math.max(0, PRESS_HOLD_MS - (performance.now() - since)),
        easing: SPRING,
        fill: 'forwards',
      })
      const end = () => {
        sink.cancel()
        rise.cancel()
      }
      rise.onfinish = end
      rising.set(plate, end)
    }
    root.addEventListener('pointerup', release, true)
    root.addEventListener('pointercancel', release, true)
  }
  root.addEventListener('pointerdown', press, true)
  return () => root.removeEventListener('pointerdown', press, true)
}
