import { fireEvent } from '@testing-library/react'
import { feelPresses } from './press.ts'
import { PRESS_HOLD_MS } from './tokens.ts'

interface Played {
  el: Element
  to: Keyframe
  cancel: ReturnType<typeof vi.fn>
}

let played: Played[] = []
let stop = () => {}

beforeEach(() => {
  vi.useFakeTimers()
  played = []
  Element.prototype.animate = function (this: Element, frames: Keyframe[]) {
    const cancel = vi.fn()
    played.push({ el: this, to: frames[1], cancel })
    return { cancel }
  } as unknown as Element['animate']
  stop = feelPresses(document)
})

afterEach(() => {
  stop()
  document.body.innerHTML = ''
  delete (Element.prototype as { animate?: unknown }).animate
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function add(html: string): Element {
  document.body.innerHTML = html
  return document.body.querySelector('[data-hit]')!
}

const press = (el: Element) => fireEvent.pointerDown(el, { button: 0 })

test('a pressed button goes down, and up again once let go', () => {
  const words = add('<button class="button"><span data-hit>Start</span></button>')
  press(words)
  expect(played).toHaveLength(1)
  expect(played[0].el).toBe(words.parentElement)
  expect(played[0].to).toMatchObject({ translate: '0 2px' })
  vi.advanceTimersByTime(500)
  expect(played).toHaveLength(1)

  // Let go anywhere.
  fireEvent.pointerUp(document.body)
  vi.advanceTimersByTime(0)
  expect(played[0].cancel).toHaveBeenCalledOnce()
  expect(played[1].to).toMatchObject({ translate: '0 0', scale: '1' })
})

test('a quick tap still shows', () => {
  press(add('<button class="button" data-hit>Start</button>'))
  fireEvent.pointerUp(document.body)
  vi.advanceTimersByTime(PRESS_HOLD_MS - 1)
  expect(played).toHaveLength(1)
  vi.advanceTimersByTime(1)
  expect(played).toHaveLength(2)
})

test('a wide row shrinks by no more px than a wide button', () => {
  const row = add('<button class="room-row" data-hit>Room</button>')
  vi.spyOn(row as HTMLElement, 'offsetWidth', 'get').mockReturnValue(400)
  press(row)
  expect(played[0].to.scale).toBe('0.975')
})

test.each([
  '<button class="button" disabled data-hit>Start</button>',
  '<button class="button" aria-disabled="true" data-hit>Start</button>',
  '<button class="card" data-hit>Burgle</button>',
  '<p data-hit>Words</p>',
])('nothing moves for %s', (html) => {
  press(add(html))
  expect(played).toEqual([])
})
