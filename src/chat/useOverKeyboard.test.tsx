import { act, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { useOverKeyboard } from './useOverKeyboard'

const PAGE = 800
const EDGE = 8

// What of the page shows: all of it, or less with a keyboard up or zoomed in.
function phone() {
  const seen = Object.assign(new EventTarget(), { offsetTop: 0, height: PAGE, scale: 1 })
  vi.stubGlobal('visualViewport', seen)
  return {
    show(next: { offsetTop?: number; height?: number; scale?: number }) {
      Object.assign(seen, next)
      act(() => void seen.dispatchEvent(new Event('resize')))
    },
  }
}

function Box({ on }: { on: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useOverKeyboard(ref, on)
  return <div ref={ref} data-testid="box" />
}

// Stands at the foot of the page, as far up as its style says.
vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
  this: HTMLElement,
) {
  const rise = Number.parseInt(this.style.getPropertyValue('--keyboard') || '0', 10)
  return { bottom: PAGE - EDGE - rise } as DOMRect
})

afterEach(() => vi.unstubAllGlobals())

const box = () => document.querySelector<HTMLElement>('[data-testid=box]')!
const rise = () => box().style.getPropertyValue('--keyboard')

test('rises over the keyboard and comes back down with it', () => {
  const { show } = phone()
  render(<Box on />)
  expect(rise()).toBe('0px')
  show({ height: 500 })
  expect(rise()).toBe('300px')
  expect(box().style.getPropertyValue('--seen')).toBe('500px')
  // The phone has slid the page up by itself.
  show({ offsetTop: 120 })
  expect(rise()).toBe('180px')
  show({ offsetTop: 0, height: PAGE })
  expect(rise()).toBe('0px')
})

test('stays put when zoomed in, and when it is off', () => {
  const { show } = phone()
  const { rerender } = render(<Box on />)
  show({ height: 400, scale: 2 })
  expect(rise()).toBe('0px')
  show({ height: 500, scale: 1 })
  expect(rise()).toBe('300px')
  rerender(<Box on={false} />)
  expect(rise()).toBe('')
  show({ height: 300 })
  expect(rise()).toBe('')
})
