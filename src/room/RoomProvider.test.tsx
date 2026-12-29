import { act, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { fakeDeps, fakeView } from '../test/fakeRoom'
import { RoomProvider } from './RoomProvider'
import { TOKEN_KEY } from '../live'
import { connectBrowser, useRoom } from './context'

function Probe() {
  const { view, status, connection, serverNow } = useRoom()
  return <output>{[view?.version ?? 'none', status, connection, serverNow()].join(' ')}</output>
}

test('follows a room and its chat with a token, and stops on unmount', () => {
  const { room, chat, connect } = fakeDeps('tok')
  const { unmount } = render(
    <RoomProvider connect={connect}>
      <Probe />
    </RoomProvider>,
  )
  for (const live of [room, chat]) {
    expect(live.start).toHaveBeenCalledOnce()
    expect(live.stop).not.toHaveBeenCalled()
  }
  unmount()
  for (const live of [room, chat]) expect(live.stop).toHaveBeenCalledOnce()
})

test('only one live room runs under StrictMode', () => {
  const rooms: ReturnType<typeof fakeDeps>['room'][] = []
  const connect = () => {
    const t = fakeDeps('tok')
    rooms.push(t.room)
    return t.deps
  }
  const tree = () => (
    <StrictMode>
      <RoomProvider connect={connect}>
        <Probe />
      </RoomProvider>
    </StrictMode>
  )
  const running = (room: (typeof rooms)[number]) =>
    room.start.mock.calls.length - room.stop.mock.calls.length
  const { rerender, unmount } = render(tree())
  const live = rooms.filter((room) => running(room) === 1)
  expect(live).toHaveLength(1)
  for (const room of rooms) if (room !== live[0]) expect(room.start).not.toHaveBeenCalled()
  rerender(tree())
  expect(rooms.filter((room) => running(room) === 1)).toEqual(live)
  unmount()
  for (const room of rooms) expect(running(room)).toBe(0)
})

test('exposes the latest view, the channel status and the server clock', () => {
  const { room, connect } = fakeDeps()
  render(
    <RoomProvider connect={connect}>
      <Probe />
    </RoomProvider>,
  )
  expect(screen.getByRole('status')).toHaveTextContent('none off connecting 1234')
  act(() => room.push(fakeView({ version: 3 }), 'CHANNEL_ERROR'))
  expect(screen.getByRole('status')).toHaveTextContent('3 CHANNEL_ERROR polling 1234')
  act(() => room.push(fakeView({ version: 4 }), 'SUBSCRIBED'))
  expect(screen.getByRole('status')).toHaveTextContent('4 SUBSCRIBED live 1234')
})

test('follows no room without a token, and starts afresh for each new one', () => {
  const { room, tokens, connect } = fakeDeps()
  render(
    <RoomProvider connect={connect}>
      <Probe />
    </RoomProvider>,
  )
  const running = () => room.start.mock.calls.length - room.stop.mock.calls.length
  expect(room.start).not.toHaveBeenCalled()
  act(() => tokens.set('one'))
  expect(running()).toBe(1)
  // Another tab joined another room.
  act(() => tokens.set('two'))
  expect(room.start).toHaveBeenCalledTimes(2)
  expect(running()).toBe(1)
  act(() => tokens.clear('two'))
  expect(running()).toBe(0)
})

test('remembers the nickname you have in the room', () => {
  const { room, tokens, connect } = fakeDeps('tok')
  render(
    <RoomProvider connect={connect}>
      <Probe />
    </RoomProvider>,
  )
  act(() => room.push(fakeView({ you: { id: 'p1', nickname: 'Fox', status: 'seated' } })))
  expect(tokens.setNickname).toHaveBeenCalledWith('Fox')
})

test('connectBrowser wires the api to the saved token and the live room', async () => {
  localStorage.clear()
  const fetchImpl = vi.fn(
    async () =>
      new Response(
        JSON.stringify({ token: 'tok', you: { id: 'p1', status: 'seated' }, version: 5 }),
      ),
  )
  vi.stubGlobal('fetch', fetchImpl)
  const deps = connectBrowser()
  const noteVersion = vi.spyOn(deps.room, 'noteVersion')
  await deps.api.join('Fox', 'KTRWM')
  expect(localStorage.getItem(TOKEN_KEY)).toBe('tok')
  expect(deps.tokens.get()).toBe('tok')
  expect(noteVersion).toHaveBeenCalledWith(5)
  vi.unstubAllGlobals()
  localStorage.clear()
})

test('useRoom outside a provider says what is missing', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() => render(<Probe />)).toThrow('useRoom needs a RoomProvider')
})
