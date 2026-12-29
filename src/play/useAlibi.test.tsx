import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { RoomContext } from '../room/context'
import type { RoomHandle } from '../room/context'
import { fakeDeps, fakeGame } from '../test/fakeRoom'
import { useAlibi } from './useAlibi'

const played = { seat: 'fox', card: { id: 'c90', kind: 'burgle' }, target: 'owl' }

function wrapper({ children }: { children: ReactNode }) {
  const { deps } = fakeDeps('tok')
  const handle: RoomHandle = {
    view: null,
    status: 'off',
    connection: 'live',
    error: null,
    serverNow: () => Date.now(),
    retry() {},
    api: deps.api,
    chat: deps.chat,
    tokens: deps.tokens,
  }
  return <RoomContext.Provider value={handle}>{children}</RoomContext.Provider>
}

afterEach(() => {
  vi.useRealTimers()
})

test('the hook closes itself at the deadline with nothing else re-rendering it', () => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
  // Owl's c7 is a cancel card.
  const game = fakeGame(['fox', 'owl', 'cat'], 'owl', {
    phase: { kind: 'window', played, alibis: [], deadline: 12_000 },
  })
  const { result } = renderHook(() => useAlibi(game), { wrapper })
  expect(result.current.held).toBe(1)
  expect(result.current.ready).toBe(true)

  act(() => vi.advanceTimersByTime(1_999))
  expect(result.current.ready).toBe(true)
  act(() => vi.advanceTimersByTime(2))
  expect(result.current.ready).toBe(false)
})

test('a deadline already past sets no timer', () => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
  const game = fakeGame(['fox', 'owl', 'cat'], 'owl', {
    phase: { kind: 'window', played, alibis: [], deadline: 9_000 },
  })
  const { result } = renderHook(() => useAlibi(game), { wrapper })
  expect(result.current.ready).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})
