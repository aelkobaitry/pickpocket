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

test('starts the live room on mount and stops it on unmount', () => {
  const { room, connect } = fakeDeps()
  const { unmount } = render(
    <RoomProvider connect={connect}>
      <Probe />
    </RoomProvider>,
  )
  expect(room.start).toHaveBeenCalledOnce()
  expect(room.stop).not.toHaveBeenCalled()
  unmount()
  expect(room.stop).toHaveBeenCalledOnce()
})

test('connects once under StrictMode', () => {
  const t = fakeDeps()
  const connect = vi.fn(t.connect)
  render(
    <StrictMode>
      <RoomProvider connect={connect}>
        <Probe />
      </RoomProvider>
    </StrictMode>,
  )
  expect(new Set(connect.mock.results.map((r) => r.value)).size).toBe(1)
  expect(t.room.start.mock.calls.length - t.room.stop.mock.calls.length).toBe(1)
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

test('refetches the view when the token changes, and remembers the nickname', () => {
  const { room, tokens, connect } = fakeDeps()
  render(
    <RoomProvider connect={connect}>
      <Probe />
    </RoomProvider>,
  )
  act(() => tokens.set('new-token'))
  expect(room.refresh).toHaveBeenCalledOnce()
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
  await deps.api.join('Fox')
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
