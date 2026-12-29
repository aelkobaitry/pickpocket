import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ApiError } from '../live/index.js'
import type { ChatMessage } from '../live/index.js'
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

type Props = Parameters<typeof ChatFeed>[0]
const onSay = vi.fn<Props['onSay']>(async () => {})
const onDraft = vi.fn()
const feed = (newest: Props['newest'] = [], messages: ChatMessage[] = [], more = {}) => (
  <ChatFeed
    newest={newest}
    said={{ messages, before: 0 }}
    game={1}
    you="fox"
    draft=""
    onDraft={onDraft}
    onSay={onSay}
    {...more}
  />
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
pointer(true)

afterEach(() => {
  vi.clearAllMocks()
  pointer(true)
})

test('only what arrives while you watch pops up, the newest at the foot', () => {
  const { rerender } = render(feed(lines(1, 2), [said(1, 'hi')]))
  expect(texts()).toEqual(['Line 1', 'Line 2', 'Owl: hi'])
  expect(fresh()).toEqual([])
  rerender(feed(lines(1, 4), [said(1, 'hi'), said(2, 'ouch')]))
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
  const messages = [said(1, 'one'), said(2, 'two')]
  const { rerender } = render(feed())
  rerender(feed([], messages, { said: { messages, before: 2 } }))
  expect(texts()).toEqual(['Owl: one', 'Owl: two'])
  expect(fresh()).toEqual([])
  rerender(feed([], [], { said: { messages: [...messages, said(3, 'three')], before: 2 } }))
  expect(fresh()).toEqual(['Owl: three'])
})

test('keeps the lines the server has let go of', () => {
  const { rerender } = render(feed(lines(1, 3)))
  rerender(feed(lines(3, 5)))
  rerender(feed(lines(6, 6)))
  expect(texts()).toEqual([1, 2, 3, 4, 5, 6].map((i) => `Line ${i}`))
})

test('names others and marks who watches, and yours stand apart with no name to see', () => {
  render(
    feed(
      [],
      [said(1, '<b>hi</b>', { watching: true }), said(2, 'nice try', { by: 'fox', name: 'Fox' })],
    ),
  )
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
  rerender(feed(lines(1, 3), [said(1, 'hi')]))
  expect(fresh()).toEqual(['Line 3', 'Owl: hi'])
  await user.click(button())
  expect(field()).toHaveFocus()
  // What comes while it is open has been seen too.
  rerender(feed(lines(1, 4), [said(1, 'hi'), said(2, 'ouch')]))
  await user.keyboard('{Escape}')
  expect(isOpen()).toBe(false)
  expect(fresh()).toEqual([])
  rerender(feed(lines(1, 5), [said(1, 'hi'), said(2, 'ouch'), said(3, 'oh')]))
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
  await user.keyboard('  nice try {Enter}')
  expect(onSay.mock.calls).toEqual([['nice try']])
  expect(field()).toHaveValue('')
  await user.keyboard('again')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  expect(onSay).toHaveBeenLastCalledWith('again')
  expect(field()).toHaveFocus()
  expect(isOpen()).toBe(true)
})

test('Enter with nothing written closes it', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  await user.keyboard('  {Enter}')
  expect(onSay).not.toHaveBeenCalled()
  expect(isOpen()).toBe(false)
  expect(button()).toHaveFocus()
})

test('takes 200 characters', () => {
  render(feed())
  fireEvent.click(button())
  expect(field()).toHaveAttribute('maxlength', '200')
})

test('says why a message didn’t go, and gives it back to send again', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  onSay.mockRejectedValueOnce(new ApiError(429, 'too-fast'))
  await user.keyboard('hello{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'You’re writing too fast. Wait a few seconds.',
  )
  expect(field()).toHaveValue('hello')
  await user.keyboard('{Enter}')
  expect(onSay).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('a message that didn’t go leaves alone what is being written by then', async () => {
  const user = userEvent.setup()
  render(feed())
  await user.click(button())
  let fail!: (error: Error) => void
  onSay.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
  await user.keyboard('one{Enter}two')
  await act(async () => fail(new TypeError('offline')))
  expect(screen.getByRole('alert')).toHaveTextContent('the table can’t be reached')
  expect(field()).toHaveValue('two')
})

test('keeps what is half written', async () => {
  const user = userEvent.setup()
  const { unmount } = render(feed())
  await user.click(button())
  await user.keyboard('wait')
  expect(onDraft).toHaveBeenLastCalledWith('wait')
  unmount()
  render(feed([], [], { draft: 'wait' }))
  await user.click(button())
  expect(field()).toHaveValue('wait')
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
  render(
    <>
      {feed(lines(1, 2), [], { draft: 'half a th' })}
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
  expect(onSay).not.toHaveBeenCalled()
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
