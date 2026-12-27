import { act, fireEvent, render, screen } from '@testing-library/react'
import { fakeView } from '../test/fakeRoom'
import { COPIED_MS, RoomLine } from './RoomLine'

const room = fakeView().room
const link = `${window.location.origin}/r/KTRWM`

function clipboard(writeText: (text: string) => Promise<void>) {
  const spy = vi.fn(writeText)
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: spy } })
  return spy
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('names the room, says who can find it and spells its code', () => {
  const { rerender } = render(<RoomLine room={room} />)
  expect(screen.getByRole('heading', { name: 'Fox’s room' })).toBeInTheDocument()
  expect(screen.getByText('Public room')).toBeInTheDocument()
  expect(screen.getByText('KTRWM')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.getByText('K T R W M')).toBeInTheDocument()
  rerender(<RoomLine room={{ ...room, isPublic: false }} />)
  expect(screen.getByText('Private room')).toBeInTheDocument()
})

test('Copy link copies it and says so for a moment', async () => {
  const written = clipboard(async () => {})
  render(<RoomLine room={room} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(written).toHaveBeenCalledExactlyOnceWith(link)
  expect(screen.getByRole('button', { name: 'Link copied' })).toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(COPIED_MS))
  expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument()
})

test('a browser that refuses gets the link to copy by hand', async () => {
  clipboard(() => Promise.reject(new DOMException('no', 'NotAllowedError')))
  render(<RoomLine room={room} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  const box = screen.getByRole('textbox', { name: 'Link to this room' }) as HTMLInputElement
  expect(box).toHaveValue(link)
  expect(box).toHaveFocus()
  expect(box.selectionEnd! - box.selectionStart!).toBe(link.length)
})

test('the room from before there were several has no line', () => {
  const { container } = render(<RoomLine room={{ ...room, code: null, name: null }} />)
  expect(container).toBeEmptyDOMElement()
})

test('the host can switch who finds it, but not while something is on its way', () => {
  const set = vi.fn()
  const { rerender } = render(<RoomLine room={room} onSetPublic={set} />)
  const group = screen.getByRole('group', { name: 'Who can find this room' })
  expect(group).toBeInTheDocument()
  const open = screen.getByRole('button', { name: 'Public' })
  const hidden = screen.getByRole('button', { name: 'Private' })
  expect(open).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(open)
  expect(set).not.toHaveBeenCalled()
  fireEvent.click(hidden)
  expect(set).toHaveBeenCalledExactlyOnceWith(false)
  rerender(<RoomLine room={room} onSetPublic={set} busy />)
  fireEvent.click(hidden)
  expect(set).toHaveBeenCalledOnce()
  rerender(<RoomLine room={{ ...room, isPublic: false }} onSetPublic={set} />)
  expect(hidden).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(/^Hidden from the list\./)).toBeInTheDocument()
})
