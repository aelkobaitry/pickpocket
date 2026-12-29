import { useEffect } from 'react'
import type { RefObject } from 'react'

const GAP = 8

// A phone's keyboard covers the foot of the page without making the page any smaller. While `on`,
// tells the element's style sheet how far to rise over it and how much height is left to see.
export function useOverKeyboard(ref: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const seen = window.visualViewport
    const el = ref.current
    if (!on || !seen || !el) return
    let rise = 0
    function place() {
      // Zoomed in, what shows is small for another reason.
      const foot = seen!.scale > 1 ? Infinity : seen!.offsetTop + seen!.height - GAP
      rise = Math.max(0, Math.round(rise + el!.getBoundingClientRect().bottom - foot))
      el!.style.setProperty('--keyboard', `${rise}px`)
      el!.style.setProperty('--seen', seen!.scale > 1 ? '100dvh' : `${Math.round(seen!.height)}px`)
    }
    place()
    seen.addEventListener('resize', place)
    seen.addEventListener('scroll', place)
    return () => {
      seen.removeEventListener('resize', place)
      seen.removeEventListener('scroll', place)
      el.style.removeProperty('--keyboard')
      el.style.removeProperty('--seen')
    }
  }, [ref, on])
}
