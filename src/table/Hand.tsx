import { Children, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'

interface HandProps {
  label?: string
  // A card is being dragged to a new place.
  dragging?: boolean
  // The id of an element that tells screen readers how to rearrange the hand.
  describedBy?: string
  children: ReactNode
}

export function Hand({ label = 'Your hand', dragging = false, describedBy, children }: HandProps) {
  const count = Children.count(children)
  const row = useRef<HTMLDivElement>(null)
  const scrolls = useOverfull(row, count)
  return (
    <div
      ref={row}
      className="hand"
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      data-scroll={scrolls || undefined}
      data-dragging={dragging ? '' : undefined}
      style={{ '--n': count } as CSSProperties}
    >
      {children}
    </div>
  )
}

// The row scrolls only when even the smallest, most overlapped cards can't fit, since a scrolling
// row would clip the fanned and raised cards of a hand that fits.
function useOverfull(row: RefObject<HTMLDivElement | null>, count: number): boolean {
  const [overfull, setOverfull] = useState(false)
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const check = () => {
      const card = el.firstElementChild
      const width = card ? Number.parseFloat(getComputedStyle(card).width) : Number.NaN
      const style = getComputedStyle(el)
      const peek = Number.parseFloat(style.getPropertyValue('--peek'))
      const needed = width * (peek * (count - 1) + 1)
      // The cards fit inside the padding kept for the fan.
      const room =
        el.clientWidth -
        (Number.parseFloat(style.paddingLeft) || 0) -
        (Number.parseFloat(style.paddingRight) || 0)
      setOverfull(needed > room + 1)
    }
    check()
    // The row's width also changes without a window resize, such as when a side panel appears.
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', check)
      return () => window.removeEventListener('resize', check)
    }
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [row, count])
  return overfull
}
