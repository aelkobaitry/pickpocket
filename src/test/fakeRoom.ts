import { vi } from 'vitest'
import { createApi } from '../live/index.js'
import type { ChannelStatus, LiveRoom, LiveState, RoomView, TokenStore } from '../live/index.js'
import type { RoomDeps } from '../room/context.ts'

export function fakeView(overrides: Partial<RoomView> = {}): RoomView {
  return {
    version: 1,
    serverNow: 0,
    room: { people: [], hostId: null, gameNumber: 0, seatNames: null },
    you: null,
    game: null,
    ...overrides,
  }
}

export function fakeTokens(initial: string | null = null): TokenStore {
  let token = initial
  let nickname: string | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => token,
    set: vi.fn((next: string | null) => {
      token = next
      for (const listener of listeners) listener()
    }),
    clear: vi.fn((expected: string) => {
      if (token !== expected) return
      token = null
      for (const listener of listeners) listener()
    }),
    nickname: () => nickname,
    setNickname: vi.fn((next: string) => {
      nickname = next
    }),
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function fakeRoom() {
  let state: LiveState<RoomView> = { view: null, channel: 'off', error: null }
  const listeners = new Set<(state: LiveState<RoomView>) => void>()
  const room = {
    start: vi.fn(),
    stop: vi.fn(),
    getState: () => state,
    listen(listener: (state: LiveState<RoomView>) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    serverNow: () => 1234,
    noteVersion: vi.fn(),
    refresh: vi.fn(),
    push(view: RoomView | null, channel: ChannelStatus = state.channel, error: unknown = null) {
      state = { view, channel, error }
      for (const listener of listeners) listener(state)
    },
  } satisfies LiveRoom<RoomView> & Record<string, unknown>
  return room
}

export function fakeDeps(token: string | null = null) {
  const room = fakeRoom()
  const tokens = fakeTokens(token)
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}', { status: 500 }))
  const api = createApi({
    token: tokens.get,
    setToken: tokens.set,
    clearToken: tokens.clear,
    fetchImpl,
  })
  const deps: RoomDeps = { api, room, tokens }
  return { deps, room, tokens, fetchImpl, connect: () => deps }
}
