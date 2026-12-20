import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import type { Card } from '../game/index.js'
import { PlayerHand } from './PlayerHand'
import { cardLabel } from './cardLook'

const def = (kind: string) => CARD_DEFS.find((d) => d.kind === kind)!
const HAND: Card[] = [
  { id: 'c1', kind: 'burgle' },
  { id: 'c2', kind: 'burn' },
  { id: 'c3', kind: 'burgle' },
]

const cardButton = (kind: string, n = 0) =>
  screen.getAllByRole('button', { name: cardLabel(kind) })[n]
const detail = () => document.querySelector('.hand-detail')

function tap(button: HTMLElement) {
  fireEvent.pointerDown(button, { pointerType: 'touch' })
  fireEvent.click(button, { detail: 1 })
}

test('every card is a face-up button in your hand', () => {
  render(<PlayerHand cards={HAND} />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(hand.querySelectorAll('button.card[data-face="up"]')).toHaveLength(3)
  expect(hand.style.getPropertyValue('--n')).toBe('3')
  expect(detail()).toBeNull()
})

test('only the cards that can answer the window are marked to rise and glow', () => {
  const { rerender } = render(<PlayerHand cards={HAND} ready={['c2']} />)
  expect(cardButton('burn')).toHaveAttribute('data-ready')
  expect(cardButton('burgle', 0)).not.toHaveAttribute('data-ready')
  expect(cardButton('burgle', 1)).not.toHaveAttribute('data-ready')
  rerender(<PlayerHand cards={HAND} />)
  expect(document.querySelectorAll('[data-ready]')).toHaveLength(0)
})

test('a tap enlarges a card with its text above, and a second tap plays it', () => {
  const onPlay = vi.fn()
  render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  tap(cardButton('burn'))
  expect(detail()).toHaveTextContent(def('burn').text)
  expect(detail()).toHaveAttribute('data-card-kind', 'burn')
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'true')
  expect(onPlay).not.toHaveBeenCalled()
  tap(cardButton('burn'))
  expect(onPlay).toHaveBeenCalledExactlyOnceWith('c2')
  expect(detail()).toBeNull()
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'false')
})

test('a tap on another card moves the enlarged card there', () => {
  const onPlay = vi.fn()
  render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  tap(cardButton('burn'))
  tap(cardButton('burgle', 1))
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
  expect(cardButton('burgle', 1)).toHaveAttribute('aria-pressed', 'true')
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'false')
  expect(onPlay).not.toHaveBeenCalled()
})

test('a second tap does nothing harmful when playing is not wired yet', () => {
  render(<PlayerHand cards={HAND} />)
  tap(cardButton('burn'))
  tap(cardButton('burn'))
  expect(detail()).toHaveAttribute('data-card-kind', 'burn')
})

test('tapping outside the hand or pressing Escape puts the card back', async () => {
  render(
    <>
      <PlayerHand cards={HAND} />
      <p>felt</p>
    </>,
  )
  tap(cardButton('burn'))
  fireEvent.pointerDown(screen.getByText('felt'), { pointerType: 'touch' })
  expect(detail()).toBeNull()
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'false')

  tap(cardButton('burn'))
  fireEvent.keyDown(cardButton('burn'), { key: 'Escape' })
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'false')
})

test('a mouse enlarges a card on hover and plays it on click', async () => {
  const onPlay = vi.fn()
  const user = userEvent.setup()
  render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  await user.hover(cardButton('burn'))
  expect(detail()).toHaveAttribute('data-card-kind', 'burn')
  expect(onPlay).not.toHaveBeenCalled()
  await user.click(cardButton('burn'))
  expect(onPlay).toHaveBeenCalledExactlyOnceWith('c2')
  await user.hover(cardButton('burgle'))
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
  await user.click(document.body)
  expect(detail()).toBeNull()
})

test('a mouse click leaves nothing enlarged once the pointer leaves the hand', async () => {
  const user = userEvent.setup()
  render(<PlayerHand cards={HAND} />)
  await user.hover(cardButton('burn'))
  await user.click(cardButton('burn'))
  expect(cardButton('burn')).toHaveFocus()
  await user.unhover(cardButton('burn'))
  expect(detail()).toBeNull()
})

test('a double-click plays the card once', async () => {
  const onPlay = vi.fn()
  const user = userEvent.setup()
  render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  await user.dblClick(cardButton('burn'))
  expect(onPlay).toHaveBeenCalledExactlyOnceWith('c2')
})

test('a quick extra tap plays the card once, and a later tap may try again', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const onPlay = vi.fn()
    render(<PlayerHand cards={HAND} onPlay={onPlay} />)
    tap(cardButton('burn'))
    tap(cardButton('burn'))
    vi.advanceTimersByTime(100)
    tap(cardButton('burn'))
    expect(onPlay).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(1_000)
    tap(cardButton('burn'))
    expect(onPlay).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

test('a screen reader click needs two presses, even after a mouse pressed and dragged away', () => {
  const onPlay = vi.fn()
  render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  fireEvent.pointerDown(cardButton('burn'), { pointerType: 'mouse' })
  fireEvent.click(cardButton('burn'), { detail: 0 })
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'true')
  expect(onPlay).not.toHaveBeenCalled()
  fireEvent.click(cardButton('burn'), { detail: 0 })
  expect(onPlay).toHaveBeenCalledExactlyOnceWith('c2')
})

test('a picked card that leaves the hand needs picking again when it comes back', () => {
  const onPlay = vi.fn()
  const { rerender } = render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  tap(cardButton('burn'))
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'true')
  rerender(<PlayerHand cards={HAND.filter((card) => card.id !== 'c2')} onPlay={onPlay} />)
  rerender(<PlayerHand cards={HAND} onPlay={onPlay} />)
  expect(cardButton('burn')).toHaveAttribute('aria-pressed', 'false')
  expect(detail()).toBeNull()
  tap(cardButton('burn'))
  expect(onPlay).not.toHaveBeenCalled()
})

test('a touch never counts as hover', () => {
  render(<PlayerHand cards={HAND} />)
  fireEvent.pointerOver(cardButton('burn'), { pointerType: 'touch' })
  expect(detail()).toBeNull()
})

test('the keyboard: focus enlarges, the first Enter or Space picks, the second plays', async () => {
  const onPlay = vi.fn()
  const user = userEvent.setup()
  render(<PlayerHand cards={HAND} onPlay={onPlay} />)
  await user.tab()
  expect(cardButton('burgle')).toHaveFocus()
  expect(detail()).toHaveAttribute('data-card-kind', 'burgle')
  await user.keyboard('{Enter}')
  expect(cardButton('burgle')).toHaveAttribute('aria-pressed', 'true')
  expect(onPlay).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  expect(onPlay).toHaveBeenCalledExactlyOnceWith('c1')

  await user.tab()
  expect(detail()).toHaveAttribute('data-card-kind', 'burn')
  expect(cardButton('burgle')).toHaveAttribute('aria-pressed', 'false')
  await user.keyboard(' ')
  expect(onPlay).toHaveBeenCalledOnce()
  await user.keyboard(' ')
  expect(onPlay).toHaveBeenLastCalledWith('c2')
})

test('a big hand keeps every card and tells the row how many to fit', () => {
  const big = Array.from({ length: 22 }, (_, i) => ({ id: `c${i}`, kind: 'burgle' }))
  render(<PlayerHand cards={big} />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(hand.querySelectorAll('button.card')).toHaveLength(22)
  expect(hand.style.getPropertyValue('--n')).toBe('22')
  expect((hand.lastElementChild as HTMLElement).style.getPropertyValue('--i')).toBe('21')
})

test('the row scrolls only when even the smallest cards can’t fit', () => {
  const big = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, kind: 'burgle' }))
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(340)
  const style = vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (el) =>
      ({
        width: '36px',
        getPropertyValue: (name: string) =>
          name === '--peek' && (el as HTMLElement).classList.contains('hand') ? '0.28' : '',
      }) as CSSStyleDeclaration,
  )
  try {
    const { rerender } = render(<PlayerHand cards={big} />)
    const hand = screen.getByRole('group', { name: 'Your hand' })
    expect(hand).toHaveAttribute('data-scroll')
    rerender(<PlayerHand cards={big.slice(0, 20)} />)
    expect(hand).not.toHaveAttribute('data-scroll')
  } finally {
    width.mockRestore()
    style.mockRestore()
  }
})

test('the row checks its fit again when it changes size, not only when the window does', () => {
  const observers: { callback: () => void; target?: Element; disconnected: boolean }[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      entry: (typeof observers)[number]
      constructor(callback: () => void) {
        this.entry = { callback, disconnected: false }
        observers.push(this.entry)
      }
      observe(target: Element) {
        this.entry.target = target
      }
      disconnect() {
        this.entry.disconnected = true
      }
    },
  )
  const big = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, kind: 'burgle' }))
  let rowWidth = 2000
  const width = vi
    .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
    .mockImplementation(() => rowWidth)
  const style = vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (el) =>
      ({
        width: '36px',
        getPropertyValue: (name: string) =>
          name === '--peek' && (el as HTMLElement).classList.contains('hand') ? '0.28' : '',
      }) as CSSStyleDeclaration,
  )
  try {
    const { unmount } = render(<PlayerHand cards={big} />)
    const hand = screen.getByRole('group', { name: 'Your hand' })
    expect(hand).not.toHaveAttribute('data-scroll')
    const observer = observers.find((o) => o.target === hand)!
    rowWidth = 340
    act(() => observer.callback())
    expect(hand).toHaveAttribute('data-scroll')
    unmount()
    expect(observer.disconnected).toBe(true)
  } finally {
    width.mockRestore()
    style.mockRestore()
    vi.unstubAllGlobals()
  }
})
