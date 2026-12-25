import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLayoutEffect, useState } from 'react'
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

describe('a raised card', () => {
  // Cards 60 by 84 and 40 apart, their tops at 500; a raised one shows well above its place.
  let spies: { mockRestore(): void }[] = []
  const at = (el: HTMLElement) => ({ c1: 0, c2: 40, c3: 80 })[el.dataset.cardId ?? '']
  beforeEach(() => {
    const proto = HTMLElement.prototype
    spies = [
      vi.spyOn(proto, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
        return at(this) ?? 0
      }),
      vi.spyOn(proto, 'offsetTop', 'get').mockReturnValue(0),
      vi.spyOn(proto, 'offsetWidth', 'get').mockReturnValue(60),
      vi.spyOn(proto, 'offsetHeight', 'get').mockReturnValue(84),
      vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockReturnValue(DOMRect.fromRect({ x: 100, y: 500, width: 140, height: 84 })),
    ]
  })
  afterEach(() => {
    for (const spy of spies) spy.mockRestore()
  })
  const raised = () =>
    [...document.querySelectorAll<HTMLElement>('.card-raised')].map((el) => el.dataset.cardId)
  const move = (el: Element, clientX: number, clientY: number) =>
    fireEvent.pointerMove(el, { pointerType: 'mouse', buttons: 0, clientX, clientY })
  const row = () => document.querySelector('.hand')!

  test('stays up while the pointer is where it was, though it has risen away', () => {
    render(<PlayerHand cards={HAND} />)
    fireEvent.pointerOver(cardButton('burn'), { pointerType: 'mouse', clientX: 170, clientY: 580 })
    expect(raised()).toEqual(['c2'])
    // The row itself, or the neighbour it uncovered, is under the pointer now.
    move(row(), 171, 581)
    expect(raised()).toEqual(['c2'])
    move(cardButton('burgle', 0), 151, 581)
    expect(raised()).toEqual(['c2'])
    expect(detail()).toHaveAttribute('data-card-kind', 'burn')
  })

  test('is the card a click plays, even where another shows through', () => {
    const onPlay = vi.fn()
    render(<PlayerHand cards={HAND} onPlay={onPlay} />)
    fireEvent.pointerOver(cardButton('burn'), { pointerType: 'mouse', clientX: 170, clientY: 580 })
    const under = cardButton('burgle', 0)
    fireEvent.pointerDown(under, { pointerType: 'mouse', clientX: 151, clientY: 581 })
    fireEvent.click(under, { detail: 1 })
    expect(onPlay).toHaveBeenCalledExactlyOnceWith('c2')
  })

  test('gives way to the next card’s place, and drops outside every place', () => {
    render(<PlayerHand cards={HAND} />)
    fireEvent.pointerOver(cardButton('burn'), { pointerType: 'mouse', clientX: 170, clientY: 580 })
    move(row(), 215, 580)
    expect(raised()).toEqual(['c3'])
    move(row(), 215, 590)
    expect(raised()).toEqual([])
    expect(detail()).toBeNull()
  })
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
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const onPlay = vi.fn()
    const user = userEvent.setup()
    render(<PlayerHand cards={HAND} onPlay={onPlay} />)
    await user.dblClick(cardButton('burn'))
    expect(onPlay).toHaveBeenCalledExactlyOnceWith('c2')
  } finally {
    vi.useRealTimers()
  }
})

test('after a press elsewhere, such as Cancel, the same card answers at once', async () => {
  // Time stands still, so the second click could never pass for a late one.
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const onPlay = vi.fn()
    const user = userEvent.setup()
    render(
      <>
        <PlayerHand cards={HAND} onPlay={onPlay} />
        <button type="button">Cancel</button>
      </>,
    )
    await user.click(cardButton('burn'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(cardButton('burn'))
    expect(onPlay).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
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

test('the row counts only the room inside the padding kept for the fan', () => {
  // 30 cards of 36px need about 328px: they fit 340px, but not 340px less 20px each side.
  const cards = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, kind: 'burgle' }))
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(340)
  let padding = '0px'
  const style = vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
    const isHand = (el as HTMLElement).classList.contains('hand')
    return {
      width: '36px',
      paddingLeft: isHand ? padding : '0px',
      paddingRight: isHand ? padding : '0px',
      getPropertyValue: (name: string) => (name === '--peek' && isHand ? '0.28' : ''),
    } as CSSStyleDeclaration
  })
  try {
    const { unmount } = render(<PlayerHand cards={cards} />)
    expect(screen.getByRole('group', { name: 'Your hand' })).not.toHaveAttribute('data-scroll')
    unmount()
    padding = '20px'
    render(<PlayerHand cards={cards} />)
    expect(screen.getByRole('group', { name: 'Your hand' })).toHaveAttribute('data-scroll')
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

describe('arranging', () => {
  const FIVE: Card[] = ['c1', 'c2', 'c3', 'c4', 'c5'].map((id, i) => ({
    id,
    kind: ['burgle', 'burn', 'pickpocket', 'scavenge', 'city-tax'][i],
  }))
  const button = (id: string) => document.querySelector<HTMLElement>(`[data-card-id="${id}"]`)!
  const order = () =>
    [...document.querySelectorAll<HTMLElement>('.hand > [data-card-id]')].map(
      (el) => el.dataset.cardId,
    )
  // Cards 40px apart, 60px wide: c1's middle at 30, c2's at 70, and so on.
  let spies: { mockRestore(): void }[] = []
  beforeEach(() => {
    spies = [
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
        this: HTMLElement,
      ) {
        const id = this.dataset.cardId
        return id ? (Number(id.slice(1)) - 1) * 40 : 0
      }),
      vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(60),
    ]
  })
  afterEach(() => {
    for (const spy of spies) spy.mockRestore()
    vi.useRealTimers()
  })

  function pointer(type: 'mouse' | 'touch', pointerId = 1) {
    return {
      down(el: HTMLElement, x: number, y = 100) {
        fireEvent.pointerDown(el, {
          pointerType: type,
          pointerId,
          isPrimary: true,
          clientX: x,
          clientY: y,
        })
      },
      move(el: HTMLElement, x: number, y = 100, buttons = 1) {
        fireEvent.pointerMove(el, {
          pointerType: type,
          pointerId,
          isPrimary: true,
          buttons,
          clientX: x,
          clientY: y,
        })
      },
      up(el: HTMLElement, x: number, y = 100) {
        fireEvent.pointerUp(el, {
          pointerType: type,
          pointerId,
          isPrimary: true,
          clientX: x,
          clientY: y,
        })
      },
    }
  }

  test('a mouse drags a card to a new place, the others open a gap, and the drop sends the order', () => {
    const onArrange = vi.fn()
    const onPlay = vi.fn()
    render(<PlayerHand cards={FIVE} onPlay={onPlay} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 33)
    expect(document.querySelector('.hand')).not.toHaveAttribute('data-dragging')
    mouse.move(button('c1'), 125, 90)
    const hand = screen.getByRole('group', { name: 'Your hand' })
    expect(hand).toHaveAttribute('data-dragging')
    expect(button('c1')).toHaveClass('card-dragging')
    expect(button('c1').style.getPropertyValue('--drag-x')).toBe('95px')
    expect(button('c1').style.getPropertyValue('--drag-y')).toBe('-10px')
    // Its middle is at 125, past c2 (70), c3 (110), not c4 (150): it lands third.
    expect(button('c1').style.getPropertyValue('--i')).toBe('2')
    expect(['c2', 'c3', 'c4'].map((id) => button(id).style.getPropertyValue('--shift'))).toEqual([
      '-40px',
      '-40px',
      '0px',
    ])
    expect(detail()).toBeNull()
    mouse.up(hand, 125, 90)
    fireEvent.click(button('c1'), { detail: 1 })
    expect(onArrange).toHaveBeenCalledExactlyOnceWith(['c2', 'c3', 'c1', 'c4', 'c5'])
    expect(onPlay).not.toHaveBeenCalled()
    expect(hand).not.toHaveAttribute('data-dragging')
    expect(button('c1')).not.toHaveClass('card-dragging')
  })

  test('a drag back to where it started sends nothing, and a wobbly click still plays', () => {
    const onArrange = vi.fn()
    const onPlay = vi.fn()
    render(<PlayerHand cards={FIVE} onPlay={onPlay} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c3'), 110)
    mouse.move(button('c3'), 140)
    mouse.move(button('c3'), 112)
    mouse.up(button('c3'), 112)
    expect(onArrange).not.toHaveBeenCalled()

    mouse.down(button('c3'), 300)
    mouse.move(button('c3'), 303, 102)
    mouse.up(button('c3'), 303, 102)
    fireEvent.click(button('c3'), { detail: 1 })
    expect(onPlay).toHaveBeenCalledExactlyOnceWith('c3')
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('a touch held still picks the card up, then it drags; a quick tap still enlarges', () => {
    vi.useFakeTimers()
    const onArrange = vi.fn()
    const onPlay = vi.fn()
    render(<PlayerHand cards={FIVE} onPlay={onPlay} onArrange={onArrange} />)
    const finger = pointer('touch')

    finger.down(button('c2'), 70)
    finger.up(button('c2'), 70)
    fireEvent.click(button('c2'), { detail: 1 })
    expect(button('c2')).toHaveAttribute('aria-pressed', 'true')
    act(() => vi.advanceTimersByTime(1_000))
    expect(document.querySelector('.card-dragging')).toBeNull()

    finger.down(button('c5'), 190)
    act(() => vi.advanceTimersByTime(349))
    expect(document.querySelector('.card-dragging')).toBeNull()
    act(() => vi.advanceTimersByTime(1))
    expect(button('c5')).toHaveClass('card-dragging')
    expect(button('c5')).toHaveAttribute('aria-pressed', 'false')
    finger.move(button('c5'), 20)
    expect(button('c5').style.getPropertyValue('--i')).toBe('0')
    finger.up(button('c5'), 20)
    fireEvent.click(button('c5'), { detail: 1 })
    expect(onArrange).toHaveBeenCalledExactlyOnceWith(['c5', 'c1', 'c2', 'c3', 'c4'])
    expect(onPlay).not.toHaveBeenCalled()
    expect(button('c5')).toHaveAttribute('aria-pressed', 'false')
  })

  test('a finger that moves before the hold is a swipe, not a drag', () => {
    vi.useFakeTimers()
    const onArrange = vi.fn()
    render(<PlayerHand cards={FIVE} onArrange={onArrange} />)
    const finger = pointer('touch')
    finger.down(button('c2'), 70)
    finger.move(button('c2'), 90)
    act(() => vi.advanceTimersByTime(1_000))
    expect(document.querySelector('.card-dragging')).toBeNull()
    finger.up(button('c2'), 90)
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('the page does not scroll under a card being dragged', () => {
    vi.useFakeTimers()
    render(<PlayerHand cards={FIVE} onArrange={vi.fn()} />)
    const scroll = () => {
      const event = new Event('touchmove', { bubbles: true, cancelable: true })
      button('c2').dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(scroll()).toBe(false)
    pointer('touch').down(button('c2'), 70)
    act(() => vi.advanceTimersByTime(350))
    expect(scroll()).toBe(true)
  })

  test('Escape or a cancelled pointer puts the card back and sends nothing', () => {
    const onArrange = vi.fn()
    render(<PlayerHand cards={FIVE} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    fireEvent.keyDown(button('c1'), { key: 'Escape' })
    expect(document.querySelector('.card-dragging')).toBeNull()
    mouse.up(button('c1'), 200)

    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    fireEvent.pointerCancel(button('c1'), { pointerType: 'mouse', pointerId: 1 })
    expect(document.querySelector('.card-dragging')).toBeNull()
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('a hand that changes mid-drag drops the drag', () => {
    const onArrange = vi.fn()
    const { rerender } = render(<PlayerHand cards={FIVE} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    rerender(<PlayerHand cards={FIVE.slice(1)} onArrange={onArrange} />)
    expect(document.querySelector('.card-dragging')).toBeNull()
    mouse.up(screen.getByRole('group', { name: 'Your hand' }), 200)
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('without onArrange, or with one card, nothing drags', () => {
    const { rerender } = render(<PlayerHand cards={FIVE} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    expect(document.querySelector('.card-dragging')).toBeNull()
    mouse.up(button('c1'), 200)
    const onArrange = vi.fn()
    rerender(<PlayerHand cards={FIVE.slice(0, 1)} onArrange={onArrange} />)
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    expect(document.querySelector('.card-dragging')).toBeNull()
  })

  test('Alt with an arrow key moves the focused card one place and keeps it focused', async () => {
    const user = userEvent.setup()
    function Arranged() {
      const [cards, setCards] = useState(FIVE)
      return (
        <PlayerHand
          cards={cards}
          onArrange={(next) => setCards(next.map((id) => FIVE.find((c) => c.id === id)!))}
        />
      )
    }
    render(<Arranged />)
    await user.tab()
    expect(button('c1')).toHaveFocus()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(order()).toEqual(['c2', 'c1', 'c3', 'c4', 'c5'])
    expect(button('c1')).toHaveFocus()
    expect(screen.getByText(`${cardLabel('burgle')} moved to place 2 of 5.`)).toBeInTheDocument()
    await user.keyboard('{Alt>}{ArrowLeft}{/Alt}{Alt>}{ArrowLeft}{/Alt}')
    expect(order()).toEqual(['c1', 'c2', 'c3', 'c4', 'c5'])
    expect(button('c1')).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(order()).toEqual(['c1', 'c2', 'c3', 'c4', 'c5'])
  })

  test('the hand tells screen readers how to rearrange it', () => {
    const { rerender } = render(<PlayerHand cards={FIVE} onArrange={vi.fn()} />)
    const hand = screen.getByRole('group', { name: 'Your hand' })
    expect(hand).toHaveAccessibleDescription(/Alt with an arrow key/)
    rerender(<PlayerHand cards={FIVE} />)
    expect(hand).not.toHaveAttribute('aria-describedby')
  })

  test('the same move announced twice is read out twice', async () => {
    const user = userEvent.setup()
    // The order never comes back, so each press announces the same place.
    render(<PlayerHand cards={FIVE} onArrange={vi.fn()} />)
    await user.tab()
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    const text = `${cardLabel('burgle')} moved to place 2 of 5.`
    const first = screen.getByText(text)
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    const second = screen.getByText(text)
    expect(second).not.toBe(first)
    expect(first).not.toBeInTheDocument()
  })

  test('Alt with an arrow on a card never navigates, even when the card can’t move', () => {
    const altKey = (id: string, key: string) => fireEvent.keyDown(button(id), { key, altKey: true })
    const { rerender } = render(<PlayerHand cards={FIVE} />)
    expect(altKey('c1', 'ArrowLeft')).toBe(false)
    expect(altKey('c3', 'ArrowRight')).toBe(false)
    rerender(<PlayerHand cards={FIVE.slice(0, 1)} onArrange={vi.fn()} />)
    expect(altKey('c1', 'ArrowRight')).toBe(false)
    expect(fireEvent.keyDown(button('c1'), { key: 'ArrowRight' })).toBe(true)
  })

  test('a drag whose pointer capture is lost is dropped', () => {
    const onArrange = vi.fn()
    render(<PlayerHand cards={FIVE} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    expect(button('c1')).toHaveClass('card-dragging')
    // The card losing its implicit capture to the row is part of starting the drag.
    fireEvent.lostPointerCapture(button('c1'), { pointerId: 1 })
    expect(button('c1')).toHaveClass('card-dragging')
    fireEvent.lostPointerCapture(document.querySelector('.hand')!, { pointerId: 1 })
    expect(document.querySelector('.card-dragging')).toBeNull()
    mouse.move(button('c1'), 120)
    mouse.up(button('c1'), 120)
    expect(document.querySelector('.card-dragging')).toBeNull()
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('a mouse that moves with no button held drops the drag', () => {
    const onArrange = vi.fn()
    render(<PlayerHand cards={FIVE} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    expect(button('c1')).toHaveClass('card-dragging')
    mouse.move(button('c1'), 150, 100, 0)
    expect(document.querySelector('.card-dragging')).toBeNull()
    mouse.up(button('c1'), 150)
    expect(onArrange).not.toHaveBeenCalled()

    // A press whose release went elsewhere doesn't start a drag on the next move either.
    mouse.down(button('c2'), 70)
    mouse.move(button('c2'), 200, 100, 0)
    mouse.move(button('c2'), 220)
    expect(document.querySelector('.card-dragging')).toBeNull()
  })

  test('leaving the window drops the drag', () => {
    vi.useFakeTimers()
    const onArrange = vi.fn()
    render(<PlayerHand cards={FIVE} onArrange={onArrange} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(document.querySelector('.card-dragging')).toBeNull()
    mouse.up(button('c1'), 200)
    expect(onArrange).not.toHaveBeenCalled()

    const finger = pointer('touch')
    finger.down(button('c2'), 70)
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    act(() => vi.advanceTimersByTime(1_000))
    expect(document.querySelector('.card-dragging')).toBeNull()
  })

  test('a drop on a hand that changed before the drag was dropped sends nothing', () => {
    const onArrange = vi.fn()
    // Releases the pointer after the new hand is on screen but before the drag is dropped.
    function Racing({ cards }: { cards: Card[] }) {
      useLayoutEffect(() => {
        if (cards === FIVE) return
        fireEvent.pointerUp(document.querySelector('.hand')!, {
          pointerType: 'mouse',
          pointerId: 1,
          isPrimary: true,
          clientX: 200,
          clientY: 100,
        })
      }, [cards])
      return <PlayerHand cards={cards} onArrange={onArrange} />
    }
    const { rerender } = render(<Racing cards={FIVE} />)
    const mouse = pointer('mouse')
    mouse.down(button('c1'), 30)
    mouse.move(button('c1'), 200)
    expect(button('c1')).toHaveClass('card-dragging')
    rerender(<Racing cards={[FIVE[1], FIVE[0], ...FIVE.slice(2)]} />)
    expect(document.querySelector('.card-dragging')).toBeNull()
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('a touch held still and let go without moving enlarges nothing and plays nothing', () => {
    vi.useFakeTimers()
    const onArrange = vi.fn()
    const onPlay = vi.fn()
    render(<PlayerHand cards={FIVE} onPlay={onPlay} onArrange={onArrange} />)
    const finger = pointer('touch')
    finger.down(button('c2'), 70)
    act(() => vi.advanceTimersByTime(400))
    expect(button('c2')).toHaveClass('card-dragging')
    finger.up(button('c2'), 70)
    fireEvent.click(button('c2'), { detail: 1 })
    expect(detail()).toBeNull()
    expect(button('c2')).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('.card-dragging')).toBeNull()
    expect(onPlay).not.toHaveBeenCalled()
    expect(onArrange).not.toHaveBeenCalled()
  })
})
