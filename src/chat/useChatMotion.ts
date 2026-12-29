import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { prefersReducedMotion } from '../motion/index.ts'
import { CHAT_CLOSE_MS, CHAT_OPEN_MS, CHAT_PUSH_MS, EASE_OUT, QUICK_MS } from '../motion/tokens.ts'

// Wide enough for the box's shadow.
const WHOLE = 'inset(-40px)'

const moves = () => typeof Element.prototype.animate === 'function' && !prefersReducedMotion()

// The part of the box that its button covers, as a clip of the box.
function buttonIn(box: DOMRect, button: DOMRect): string {
  const sides = [
    button.top - box.top,
    box.right - button.right,
    box.bottom - button.bottom,
    button.left - box.left,
  ]
  return `inset(${sides.map((side) => `${Math.max(0, Math.round(side))}px`).join(' ')})`
}

// The box opens out of its button and closes back into it. Nothing waits for that: the open box can
// be used at once, and what closes is a picture of it.
export function useChatMotion(root: RefObject<HTMLElement | null>, open: boolean) {
  const from = useRef<DOMRect | null>(null)
  const picture = useRef<{ el: HTMLElement; box: DOMRect; scrolled: number } | null>(null)
  const closing = useRef<HTMLElement | null>(null)

  useLayoutEffect(() => {
    const el = root.current
    if (!el || !moves()) return
    closing.current?.remove()
    closing.current = null
    if (open && from.current) {
      const clip = buttonIn(el.getBoundingClientRect(), from.current)
      el.animate([{ clipPath: clip }, { clipPath: WHOLE }], {
        duration: CHAT_OPEN_MS,
        easing: EASE_OUT,
      })
      for (const part of el.children) {
        part.animate([{ opacity: 0, transform: 'translateY(10px)' }, {}], {
          duration: CHAT_OPEN_MS - 60,
          delay: 60,
          easing: EASE_OUT,
          fill: 'backwards',
        })
      }
    }
    const button = el.querySelector('.chat-button')
    if (!open && picture.current && button) {
      const { el: left, box, scrolled } = picture.current
      picture.current = null
      closing.current = left
      el.parentElement?.append(left)
      left.querySelector('.chat-scroll')!.scrollTop = scrolled
      const clip = buttonIn(box, button.getBoundingClientRect())
      const shrink = left.animate([{ clipPath: WHOLE }, { clipPath: clip }], {
        duration: CHAT_CLOSE_MS,
        easing: 'cubic-bezier(0.5, 0, 0.7, 0.4)',
        fill: 'both',
      })
      shrink.onfinish = () => left.remove()
    }
  }, [open, root])

  useLayoutEffect(() => () => closing.current?.remove(), [])

  // Called just before it opens or closes, while what is there now can still be measured.
  return function before(button: HTMLElement | null) {
    const el = root.current
    if (!el || !moves()) return
    if (button) {
      from.current = button.getBoundingClientRect()
      return
    }
    picture.current = {
      el: pictureOf(el),
      box: el.getBoundingClientRect(),
      scrolled: el.querySelector('.chat-scroll')!.scrollTop,
    }
  }
}

function pictureOf(el: HTMLElement): HTMLElement {
  const box = el.getBoundingClientRect()
  const copy = el.cloneNode(true) as HTMLElement
  copy.setAttribute('inert', '')
  copy.setAttribute('aria-hidden', 'true')
  copy.querySelectorAll('[role]').forEach((part) => part.removeAttribute('role'))
  Object.assign(copy.style, {
    top: `${box.top}px`,
    height: `${box.height}px`,
    boxSizing: 'border-box',
    pointerEvents: 'none',
  })
  return copy
}

// In the open box a new line pushes the others up instead of making them jump.
export function useLinesPush(
  scroll: RefObject<HTMLElement | null>,
  lines: RefObject<HTMLElement | null>,
  open: boolean,
  last: string | undefined,
) {
  const was = useRef({ open, last, height: 0 })
  useLayoutEffect(() => {
    const list = lines.current
    if (!list) return
    const before = was.current
    was.current = { open, last, height: list.offsetHeight }
    const by = list.offsetHeight - before.height
    const read = open && before.open && last !== before.last && by > 0
    // Someone reading further up stays where they are.
    if (!read || (scroll.current?.scrollTop ?? 0) !== 0 || !moves()) return
    const timing = { duration: CHAT_PUSH_MS, easing: EASE_OUT }
    list.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], timing)
    list.lastElementChild?.animate([{ opacity: 0 }, {}], { ...timing, duration: QUICK_MS })
  })
}
