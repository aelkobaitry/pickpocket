import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ChatFeed } from './ChatFeed'

// As logLines gives them: newest first, from the turns the server still holds.
const lines = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ key: `${to - i}`, text: `Line ${to - i}` }))

const items = () => within(screen.getByRole('log')).queryAllByRole('listitem')
const texts = () => items().map((li) => li.textContent)
const fresh = () => items().flatMap((li) => (li.dataset.fresh ? [li.textContent] : []))
const box = () => screen.getByRole('button', { name: 'Chat is coming soon' })
const isOpen = () => box().getAttribute('aria-expanded') === 'true'

test('only lines that arrive while you watch pop up, the newest at the foot', () => {
  const { rerender } = render(<ChatFeed newest={lines(1, 2)} />)
  expect(texts()).toEqual(['Line 1', 'Line 2'])
  expect(fresh()).toEqual([])
  rerender(<ChatFeed newest={lines(1, 4)} />)
  expect(texts()).toEqual(['Line 1', 'Line 2', 'Line 3', 'Line 4'])
  expect(fresh()).toEqual(['Line 3', 'Line 4'])
})

test('a game that starts empty shows its first line', () => {
  const { rerender } = render(<ChatFeed newest={[]} />)
  expect(items()).toEqual([])
  rerender(<ChatFeed newest={lines(0, 0)} />)
  expect(fresh()).toEqual(['Line 0'])
})

test('keeps the lines the server has let go of', () => {
  const { rerender } = render(<ChatFeed newest={lines(1, 3)} />)
  rerender(<ChatFeed newest={lines(3, 5)} />)
  rerender(<ChatFeed newest={lines(6, 6)} />)
  expect(texts()).toEqual(
    lines(1, 6)
      .map((line) => line.text)
      .toReversed(),
  )
})

test('a press on the box opens every line, and another closes them, read', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<ChatFeed newest={lines(1, 2)} />)
  rerender(<ChatFeed newest={lines(1, 3)} />)
  expect(isOpen()).toBe(false)
  await user.click(box())
  expect(isOpen()).toBe(true)
  // One that comes while it is open has been seen too.
  rerender(<ChatFeed newest={lines(1, 4)} />)
  await user.click(box())
  expect(isOpen()).toBe(false)
  expect(fresh()).toEqual([])
  rerender(<ChatFeed newest={lines(1, 5)} />)
  expect(fresh()).toEqual(['Line 5'])
})

test('a press anywhere else closes it, and one inside doesn’t', async () => {
  const user = userEvent.setup()
  render(
    <>
      <ChatFeed newest={lines(1, 2)} />
      <button type="button">Elsewhere</button>
    </>,
  )
  await user.click(box())
  await user.click(screen.getByText('Line 1'))
  expect(isOpen()).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Elsewhere' }))
  expect(isOpen()).toBe(false)
})

test('Escape closes it and nothing else', async () => {
  const user = userEvent.setup()
  const onKey = vi.fn()
  document.addEventListener('keydown', onKey)
  render(<ChatFeed newest={lines(1, 2)} />)
  await user.click(box())
  onKey.mockClear()
  await user.keyboard('{Escape}')
  expect(isOpen()).toBe(false)
  expect(onKey).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(onKey).toHaveBeenCalledOnce()
  document.removeEventListener('keydown', onKey)
})

test('Enter opens it only while nothing has the focus', async () => {
  const user = userEvent.setup()
  const onPlay = vi.fn()
  render(
    <>
      <ChatFeed newest={lines(1, 2)} />
      <button type="button" onClick={onPlay}>
        Burn
      </button>
    </>,
  )
  const card = screen.getByRole('button', { name: 'Burn' })
  act(() => card.focus())
  await user.keyboard('{Enter}')
  expect(onPlay).toHaveBeenCalledOnce()
  expect(isOpen()).toBe(false)
  act(() => card.blur())
  await user.keyboard('{Enter}')
  expect(isOpen()).toBe(true)
})

test('Enter leaves it closed under a panel that covers the table', () => {
  render(
    <div inert>
      <ChatFeed newest={lines(1, 2)} />
    </div>,
  )
  fireEvent.keyDown(document.body, { key: 'Enter' })
  expect(document.querySelector('.chat[data-open]')).toBeNull()
})
