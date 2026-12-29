// Helpers for the drawn examples: a finger to see, presses, and one place for the motion values.
export const params = new URLSearchParams(window.location.search)
export const isNew = params.get('v') === 'new'
// Everything before this is warm-up that the recorder leaves out.
export const PRE = 1500
export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
export const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)'

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) =>
  root.querySelector<T>(sel)
export const $$ = <T extends HTMLElement = HTMLElement>(
  sel: string,
  root: ParentNode = document,
) => [...root.querySelectorAll<T>(sel)]

export function at(ms: number, run: () => void) {
  setTimeout(run, PRE + ms)
}

export function make(className: string, parent: Element, tag = 'div'): HTMLElement {
  const el = document.createElement(tag)
  el.className = className
  parent.append(el)
  return el
}

const middle = (el: Element) => {
  const box = el.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

// A fingertip lands on `find()` at `ms`, stays `hold`, and goes.
export function finger(ms: number, find: () => Element | null, hold = 140) {
  at(ms - 260, () => {
    const el = find()
    if (!el) return
    const { x, y } = middle(el)
    const tip = make('idea-finger', document.body)
    tip.style.left = `${x}px`
    tip.style.top = `${y}px`
    const total = 260 + hold + 240
    tip.animate(
      [
        { offset: 0, opacity: 0, transform: 'translate(-50%, -50%) scale(1.7)' },
        { offset: 200 / total, opacity: 1, transform: 'translate(-50%, -50%) scale(1.15)' },
        { offset: 260 / total, opacity: 1, transform: 'translate(-50%, -50%) scale(0.9)' },
        {
          offset: (260 + hold) / total,
          opacity: 1,
          transform: 'translate(-50%, -50%) scale(0.9)',
        },
        { offset: 1, opacity: 0, transform: 'translate(-50%, -50%) scale(1.5)' },
      ],
      { duration: total, fill: 'both' },
    )
  })
}

export function press(el: Element | null) {
  if (!el) throw new Error('nothing to press')
  const { x, y } = middle(el)
  const init = {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    isPrimary: true,
    pointerType: 'touch',
  }
  el.dispatchEvent(new PointerEvent('pointerdown', init))
  el.dispatchEvent(new PointerEvent('pointerup', init))
  el.dispatchEvent(new MouseEvent('click', { ...init, detail: 1 }))
}

// Lands on the right half of a card in a hand, which its neighbour doesn't cover there on the left.
export function tap(ms: number, find: () => Element | null) {
  finger(ms, find)
  at(ms, () => press(find()))
}
