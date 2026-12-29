import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiError } from '../live/index.js'
import type { ChatMessage } from '../live/index.js'
import { fakeChat } from '../test/fakeRoom'
import { ChatFeed } from './ChatFeed'

// As logLines gives them: newest first, from the turns the server still holds.
const lines = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ key: `${to - i}`, parts: [`Line ${to - i}`] }))
const said = (n: number, text: string, more: Partial<ChatMessage> = {}): ChatMessage => ({
  n,
  by: 'owl',
  name: 'Owl',
  game: 1,
  line: 100,
  text,
  ...more,
})

let chat = fakeChat()
const say = (...messages: ChatMessage[]) =>
  act(() => chat.push({ messages: [...chat.getState().messages, ...messages] }))
const feed = (newest: Parameters<typeof ChatFeed>[0]['newest'] = []) => (
  <ChatFeed newest={newest} chat={chat} game={1} you="fox" />
)

const items = () => within(screen.getByRole('log', { name: 'Chat' })).queryAllByRole('listitem')
const texts = () => items().map((li) => li.textContent)
const fresh = () => items().flatMap((li) => (li.dataset.fresh ? [li.textContent] : []))
const button = () => screen.getByRole('button', { name: 'Chat' })
const field = () => screen.getByRole('textbox', { name: 'Message the table' })
const isOpen = () => screen.queryByRole('textbox') !== null

// A mouse, unless a test says that a finger is all there is.
function pointer(fine: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: fine && query.includes('fine') }))
}

beforeEach(() => {
  pointer(true)
  chat = fakeChat()
})

test('only what arrives while you watch pops up, the newest at the foot', () => {
  say(said(1, 'hi'))
  const { rerender } = render(feed(lines(1, 2)))
  expect(texts()).toEqual(['Line 1', 'Line 2', 'Owl: hi'])
  expect(fresh()).toEqual([])
  rerender(feed(lines(1, 4)))
  say(said(2, 'ouch'))
  expect(texts()).toEqual(['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Owl: hi', 'Owl: ouch'])
  expect(fresh()).toEqual(['Line 3', 'Line 4', 'Owl: ouch'])
})

test('a game that starts empty shows its first line', () => {
  const { rerender } = render(feed())
  expect(items()).toEqual([])
  rerender(feed(lines(0, 0)))
  expect(fresh()).toEqual(['Line 0'])
})

test('what was said before you came doesn’t pop up when it arrives', () => {
  render(feed())
  act(() => chat.push({ messages: [said(1, 'one'), said(2, 'two')], before: 2 }))
  expect(texts()).toEqual(['Owl: one', 'Owl: two'])
  expect(fresh()).toEqual([])
  say(said(3, 'three'))
  expect(fresh()).toEqual(['Owl: three'])
})

test('keeps the lines the server has let go of', () => {
  const { rerender } = render(feed(lines(1, 3)))
  rerender(feed(lines(3, 5)))
  rerender(feed(lines(6, 6)))
  expect(texts()).toEqual([1, 2, 3, 4, 5, 6].map((i) => `Line ${i}`))
})

test('names others and marks who watches, and yours stand apart with no name to see', () => {
  say(said(1, '<b>hi</b>', { watching: true }), said(2, 'nice try', { by: 'fox', name: 'Fox' }))
  render(feed())
  const [theirs, mine] = items()
  expect(theirs).toHaveTextContent('Owl (watching): <b>hi</b>')
  expect(theirs).not.toHaveAttribute('data-mine')
  expect(mine).toHaveAttribute('data-mine')
  // Only a screen reader needs telling.
  expect(mine).toHaveTextContent('You: nice try')
  expect(within(mine).getByText('You:')).toHaveClass('visually-hidden')
})

test('colours the names and the card titles in the game’s lines', () => {
  const parts = [
    { who: 'you' as const, text: 'You' },
    ' played ',
    { kind: 'raise-dead', text: 'Raise Dead' },
    '.',
  ]
  render(feed([{ key: '0', parts }]))
  expect(texts()).toEqual(['You played Raise Dead.'])
  expect(screen.getByText('You')).toHaveAttribute('data-who', 'you')
  expect(screen.getByText('Raise Dead')).toHaveAttribute('data-rarity', 'legendary')
})

test('a press on the button opens it to write in, and what is there then has been read', async () => {
  const user = userEvent.setup()
  const { rerender } = render(feed(lines(1, 2)))
  rerender(feed(lines(1, 3)))
  say(said(1, 'hi'))
  expect(fresh()).toEqual(['Line 3', 'Owl: hi'])
  await user.click(button())
  expect(field()).toHaveFocus()
  // What comes while it is open has been seen too.
  rerender(feed(lines(1, 4)))
  say(said(2, 'ouch'))
  await user.keyboard('{Escape}')
  expect(isOpen()).toBe(false)
  expect(fresh()).toEqual([])
  rerender(feed(lines(1, 5)))
  say(said(3, 'oh'))
  expect(fresh()).toEqual(['Line 5', 'Owl: oh'])
})

test('on a phone it opens to read, and the keyboard waits for a tap on the field', async () => {
  pointer(false)
  const user = userEvent.setup()
  render(feed(lines(1, 2)))
  await user.click(button())
  expect(field()).not.toHaveFocus()
  expect(document.querySelector('.chat-scroll')).toHaveFocus()
})

test('Enter and Send send what is written, and the field is ready for more', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  await user.keyboard('nice try{Enter}')
  expect(chat.write).toHaveBeenLastCalledWith('nice try')
  expect(chat.send).toHaveBeenCalledOnce()
  expect(field()).toHaveValue('')
  await user.keyboard('again')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  expect(chat.send).toHaveBeenCalledTimes(2)
  expect(field()).toHaveFocus()
})

test('Enter with nothing written closes it', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  await user.keyboard('  {Enter}')
  expect(chat.send).not.toHaveBeenCalled()
  expect(isOpen()).toBe(false)
  expect(button()).toHaveFocus()
})

test('Enter held down sends once, and neither closes the chat nor opens it again', () => {
  render(feed())
  fireEvent.click(button())
  // False when the key press was stopped, so it sends nothing.
  const held = (target: HTMLElement) => fireEvent.keyDown(target, { key: 'Enter', repeat: true })
  expect(fireEvent.keyDown(field(), { key: 'Enter' })).toBe(true)
  expect(held(field())).toBe(false)
  fireEvent.keyDown(field(), { key: 'Escape' })
  expect(held(button())).toBe(false)
})

test('takes 200 characters', () => {
  render(feed())
  fireEvent.click(button())
  expect(field()).toHaveAttribute('maxlength', '200')
})

test('says why a message didn’t go, closed too, until you have closed it since', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  await user.keyboard('{Escape}')
  act(() => chat.push({ draft: 'hello', error: new ApiError(429, 'too-fast') }))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'You’re writing too fast. Wait a few seconds.',
  )
  await user.click(button())
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(field()).toHaveValue('hello')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('keeps what is half written when it closes, and on the next screen', async () => {
  const user = userEvent.setup()
  const { unmount } = render(feed())
  await user.click(button())
  await user.keyboard('wait for me{Escape}')
  await user.click(button())
  expect(field()).toHaveValue('wait for me')
  unmount()
  render(feed())
  await user.click(button())
  expect(field()).toHaveValue('wait for me')
})

test('shows what you have just said, wherever you had scrolled to, and stays for others', async () => {
  const user = userEvent.setup()
  render(feed(lines(1, 30)))
  const list = document.querySelector('.chat-scroll')!
  await user.click(button())
  list.scrollTop = -200
  say(said(1, 'hi'))
  expect(list.scrollTop).toBe(-200)
  say(said(2, 'me', { by: 'fox' }))
  expect(list.scrollTop).toBe(0)
})

test('a press anywhere else closes it, and one inside doesn’t', async () => {
  const user = userEvent.setup()
  render(
    <>
      {feed(lines(1, 2))}
      <button type="button">Elsewhere</button>
    </>,
  )
  await user.click(button())
  await user.click(screen.getByText('Line 1'))
  expect(isOpen()).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Elsewhere' }))
  expect(isOpen()).toBe(false)
  expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus()
})

test('Escape closes it and nothing else, and the focus goes to its button', async () => {
  const user = userEvent.setup()
  const onKey = vi.fn()
  document.addEventListener('keydown', onKey)
  render(feed(lines(1, 2)))
  await user.click(button())
  onKey.mockClear()
  await user.keyboard('{Escape}')
  expect(isOpen()).toBe(false)
  expect(button()).toHaveFocus()
  expect(onKey).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(onKey).toHaveBeenCalledOnce()
  document.removeEventListener('keydown', onKey)
})

test('Enter opens it only while nothing has the focus, and sends nothing', async () => {
  const user = userEvent.setup()
  const onPlay = vi.fn()
  chat.push({ draft: 'half a th' })
  render(
    <>
      {feed(lines(1, 2))}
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
  expect(field()).toHaveFocus()
  expect(chat.send).not.toHaveBeenCalled()
})

test('opens and closes at the newest, wherever you had scrolled to', async () => {
  const user = userEvent.setup()
  render(feed(lines(1, 30)))
  const list = document.querySelector('.chat-scroll')!
  await user.click(button())
  list.scrollTop = -200
  await user.keyboard('{Escape}')
  expect(list.scrollTop).toBe(0)
})

test('leaves Enter and Escape to a panel that covers the table', () => {
  const page = (covered: boolean) => <div inert={covered}>{feed(lines(1, 2))}</div>
  const shown = () => document.querySelector('.chat[data-open]')
  const { rerender } = render(page(true))
  fireEvent.keyDown(document.body, { key: 'Enter' })
  expect(shown()).toBeNull()
  rerender(page(false))
  fireEvent.keyDown(document.body, { key: 'Enter' })
  expect(shown()).not.toBeNull()
  rerender(page(true))
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(shown()).not.toBeNull()
})

test('your message shows at once, dimmed, and stays the same line when the server has it', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  act(() => chat.push({ sending: [{ id: 1, text: 'me' }] }))
  const line = items()[0]
  expect(line).toHaveTextContent('You: me')
  expect(line).toHaveAttribute('data-sending')
  act(() => chat.push({ sending: [], messages: [{ ...said(1, 'me', { by: 'fox' }), sent: 1 }] }))
  expect(items()).toEqual([line])
  expect(line).not.toHaveAttribute('data-sending')
})

test('writing too fast holds Send back for as long as the server says', () => {
  vi.useFakeTimers()
  try {
    render(feed())
    fireEvent.click(button())
    act(() => chat.push({ draft: 'hello', error: new ApiError(429, 'too-fast', undefined, 800) }))
    const send = () => screen.getByRole('button', { name: 'Send' })
    expect(screen.getByRole('alert')).toHaveTextContent('writing too fast')
    expect(send()).toHaveAttribute('aria-disabled', 'true')
    const refill = document.querySelector<HTMLElement>('.chat-refill')!
    expect(refill.style.getPropertyValue('--wait')).toBe('800ms')
    fireEvent.submit(document.querySelector('.chat-write')!)
    expect(chat.send).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(799))
    expect(send()).toHaveAttribute('aria-disabled')
    act(() => vi.advanceTimersByTime(1))
    expect(send()).not.toHaveAttribute('aria-disabled')
    fireEvent.submit(document.querySelector('.chat-write')!)
    expect(chat.send).toHaveBeenCalledOnce()

    // The reason stays long enough to read, and over the closed box until it is opened.
    act(() => vi.advanceTimersByTime(2199))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    act(() => chat.push({ error: new ApiError(429, 'too-fast', undefined, 40) }))
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    fireEvent.click(button())
    expect(send()).not.toHaveAttribute('aria-disabled')
  } finally {
    vi.useRealTimers()
  }
})

describe('moving', () => {
  const animations: { el: Element; frames: Keyframe[]; done: () => void }[] = []
  beforeEach(() => {
    animations.length = 0
    Element.prototype.animate = function (this: Element, frames: Keyframe[]) {
      const animation = { onfinish: null as null | (() => void) }
      animations.push({ el: this, frames, done: () => animation.onfinish?.() })
      return animation
    } as unknown as Element['animate']
  })
  afterEach(() => {
    delete (Element.prototype as { animate?: unknown }).animate
  })
  const clips = () => animations.filter(({ frames }) => frames[0].clipPath)

  test('the box opens out of its button, and a picture of it closes back', () => {
    render(feed(lines(1, 2)))
    fireEvent.click(button())
    expect(clips()).toHaveLength(1)
    expect(clips()[0].el).toBe(document.querySelector('.chat'))

    fireEvent.pointerDown(document.body)
    // The real one is closed and ready at once.
    expect(isOpen()).toBe(false)
    expect(button()).toBeEnabled()
    const picture = document.querySelectorAll('.chat')[1]
    expect(clips()[1].el).toBe(picture)
    expect(picture).toHaveAttribute('inert')
    expect(screen.getAllByRole('log')).toHaveLength(1)
    act(() => clips()[1].done())
    expect(document.querySelectorAll('.chat')).toHaveLength(1)
  })

  test('opening it again, or leaving, takes the picture away', () => {
    const { unmount } = render(feed(lines(1, 2)))
    fireEvent.click(button())
    fireEvent.pointerDown(document.body)
    fireEvent.click(button())
    expect(document.querySelectorAll('.chat')).toHaveLength(1)
    fireEvent.pointerDown(document.body)
    unmount()
    expect(document.querySelectorAll('.chat')).toHaveLength(0)
  })

  test('a new line pushes the others up in the open box, unless you read further up', () => {
    let height = 100
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => height)
    render(feed(lines(1, 2)))
    const pushes = () => animations.filter(({ el }) => el.classList.contains('chat-lines'))
    const add = (n: number) => {
      height += 30
      say(said(n, 'hi'))
    }
    add(1)
    expect(pushes()).toHaveLength(0)
    fireEvent.click(button())
    add(2)
    expect(pushes().map(({ frames }) => frames[0].transform)).toEqual(['translateY(30px)'])
    document.querySelector('.chat-scroll')!.scrollTop = -50
    add(3)
    expect(pushes()).toHaveLength(1)
    vi.restoreAllMocks()
  })
})
