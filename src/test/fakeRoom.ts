import { vi } from 'vitest'
import { createApi } from '../live/index.js'
import type {
  ChannelStatus,
  ChatState,
  LiveChat,
  LiveRoom,
  LiveState,
  Removal,
  RemovedFrom,
  RoomView,
  TokenStore,
} from '../live/index.js'
import type { Card, PlayerView } from '../game/index.js'
import type { RoomDeps } from '../room/context.ts'

export function fakeView(overrides: Partial<RoomView> = {}): RoomView {
  return {
    version: 1,
    serverNow: 0,
    room: {
      id: 'r1',
      code: 'KTRWM',
      name: 'Fox’s room',
      isPublic: true,
      people: [],
      hostId: null,
      gameNumber: 0,
      seatNames: null,
    },
    you: { id: 'fox', nickname: 'Fox', status: 'seated' },
    game: null,
    ...overrides,
  }
}

// A game view as the server sends it: seats get 7 cards, and the first has the turn and drew an 8th.
export function fakeGame(
  seatIds: string[],
  you: string | null,
  overrides: Partial<PlayerView> = {},
): PlayerView {
  const counts = seatIds.map((_, i) => (i === 0 ? 8 : 7))
  const mine = you === null ? -1 : seatIds.indexOf(you)
  const hand: Card[] | null =
    mine < 0
      ? null
      : Array.from({ length: counts[mine] }, (_, i) => ({
          id: `c${i + 1}`,
          kind: [
            'pickpocket',
            'burgle',
            'city-tax',
            'burn',
            'giant-shield',
            'scavenge',
            'decoy-trap',
          ][i % 7],
        }))
  return {
    you: mine < 0 ? null : you,
    hand,
    seats: seatIds.map((id, i) => ({
      id,
      cardCount: counts[i],
      out: false,
      shielded: false,
      inFront: [],
      away: false,
      skipNext: false,
      extraTurns: 0,
      noDraw: false,
      turnPlays: 1,
    })),
    discard: [],
    drawCount: 11,
    turn: { seat: seatIds[0], bonusPlays: 0 },
    finishOrder: [],
    phase: { kind: 'play', deadline: 60_000 },
    log: [],
    config: {
      turnMs: 60_000,
      windowMs: 7_000,
      choiceMs: 15_000,
      faceUpChoiceMs: 60_000,
      ownChoiceMs: 60_000,
      botDelayMs: 1_500,
    },
    ...overrides,
  }
}

export function fakeTokens(initial: string | null = null): TokenStore {
  let token = initial
  let nickname: string | null = null
  let removals: Removal[] = []
  let removedFrom: string | null = null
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
    remove: vi.fn((sent: string, room: RemovedFrom) => {
      removals = [...removals, { token: sent, ...room }]
      if (token !== sent) return
      removedFrom = room.name
      token = null
      for (const listener of listeners) listener()
    }),
    removals: () => removals,
    removedFrom: () => removedFrom,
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

export function fakeChat() {
  let state: ChatState = { messages: [], sending: [], before: 0, draft: '', error: null }
  const listeners = new Set<() => void>()
  function push(next: Partial<ChatState>) {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  return {
    start: vi.fn(),
    stop: vi.fn(),
    getState: () => state,
    listen(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    write: vi.fn((draft: string) => push({ draft })),
    send: vi.fn(async () => push({ draft: '' })),
    dismiss: vi.fn(() => push({ error: null })),
    push,
  } satisfies LiveChat & Record<string, unknown>
}

export function fakeDeps(token: string | null = null) {
  const room = fakeRoom()
  const chat = fakeChat()
  const tokens = fakeTokens(token)
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response('{}', { status: 500 }))
  const api = createApi({
    token: tokens.get,
    setToken: tokens.set,
    clearToken: tokens.clear,
    onRemoved: tokens.remove,
    removed: () => tokens.removals().map((r) => r.token),
    fetchImpl,
  })
  const deps: RoomDeps = { api, room, chat, tokens }
  return { deps, room, chat, tokens, fetchImpl, connect: () => deps }
}

// A choice's strike when no Counterattack turned the card.
export function strikeOf(played: { seat: string; target?: string }) {
  return played.target === undefined
    ? { seat: played.seat }
    : { seat: played.seat, target: played.target }
}
