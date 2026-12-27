import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  FIRST_VIEW_RETRY_MS,
  HEARTBEAT_MS,
  HIDDEN_PAUSE_MS,
  HINT_GAP_MS,
  POLL_MS,
  REFETCH_DEBOUNCE_MS,
  TICK_DELAY_MS,
  TICK_RETRY_MS,
  WINDOW_POLL_MS,
  createLiveRoom,
  deadlineOf,
} from './liveRoom.js'
import type { ChannelHandlers, LiveView, VersionReply, Visibility } from './liveRoom.js'
import { DEFAULT_GAME_CONFIG } from '../game/index.js'
import { createApi } from './api.js'
import { HIDDEN_HEADER } from './protocol.js'

interface Fake {
  room: string
  version: number
  deadline: number | null
  skew: number
  token: boolean
}

function setup(initial: Partial<Fake> = {}) {
  const server: Fake = {
    room: 'r1',
    version: 1,
    deadline: null,
    skew: 0,
    token: true,
    ...initial,
  }
  const viewOf = (): LiveView => ({
    version: server.version,
    serverNow: Date.now() + server.skew,
    room: { id: server.room },
    game: server.deadline === null ? null : { phase: { kind: 'play', deadline: server.deadline } },
  })
  const fetchView = vi.fn(async () => viewOf())
  const tick = vi.fn(async (): Promise<VersionReply> => ({ version: server.version }))
  const heartbeat = vi.fn(async (): Promise<VersionReply | null> =>
    server.token ? { version: server.version } : null,
  )
  const channels: ChannelHandlers[] = []
  const unsubscribe = vi.fn()
  const subscribe = vi.fn((_roomId: string, handlers: ChannelHandlers) => {
    channels.push(handlers)
    return unsubscribe
  })
  let hidden = false
  let visibilityListener = () => {}
  const visibility: Visibility = {
    hidden: () => hidden,
    onChange(listener) {
      visibilityListener = listener
      return () => {}
    },
  }
  const onError = vi.fn()
  const room = createLiveRoom({ fetchView, tick, heartbeat, subscribe, visibility, onError })
  return {
    server,
    room,
    fetchView,
    tick,
    heartbeat,
    subscribe,
    unsubscribe,
    onError,
    viewOf,
    channel: () => channels.at(-1)!,
    channels,
    setHidden(value: boolean) {
      hidden = value
      visibilityListener()
    },
  }
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000)
})

afterEach(() => vi.useRealTimers())

describe('view fetching', () => {
  test('fetches the view on start and polls it every 15 s', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
    expect(t.room.getState().view?.version).toBe(1)
    await advance(POLL_MS - 1)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    await advance(POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
  })

  test('tries again after 5 s while there is no view to show', async () => {
    const t = setup({ token: false })
    t.fetchView.mockRejectedValueOnce(new Error('offline'))
    t.room.start()
    await advance(0)
    expect(t.onError).toHaveBeenCalledOnce()
    expect(t.room.getState().view).toBeNull()
    await advance(FIRST_VIEW_RETRY_MS)
    expect(t.room.getState().view?.version).toBe(1)
  })

  test('keeps the last fetch error until a fetch succeeds', async () => {
    const t = setup()
    const offline = new Error('offline')
    t.fetchView.mockRejectedValueOnce(offline)
    t.room.start()
    await advance(0)
    expect(t.room.getState().error).toBe(offline)
    await advance(POLL_MS)
    expect(t.room.getState()).toMatchObject({ view: { version: 1 }, error: null })
    const busy = new Error('busy')
    t.fetchView.mockRejectedValueOnce(busy)
    await advance(POLL_MS)
    expect(t.room.getState()).toMatchObject({ view: { version: 1 }, error: busy })
    t.fetchView.mockResolvedValueOnce({ ...t.viewOf(), version: 0 })
    await advance(POLL_MS)
    expect(t.room.getState()).toMatchObject({ view: { version: 1 }, error: null })
  })

  test('ignores a view older than the one shown but takes one with the same version', async () => {
    const t = setup({ version: 5 })
    t.room.start()
    await advance(0)
    const first = t.room.getState().view
    t.fetchView.mockResolvedValueOnce({ ...t.viewOf(), version: 4 })
    await advance(POLL_MS)
    expect(t.room.getState().view).toBe(first)
    await advance(POLL_MS)
    expect(t.room.getState().view).not.toBe(first)
    expect(t.room.getState().view?.version).toBe(5)
  })

  test('polls fast while a cancel window is open without a channel, then slows down', async () => {
    const t = setup()
    const deadline = Date.now() + 3_000
    const played = { seat: 'fox', card: { id: 'c1', kind: 'burgle' } }
    t.fetchView.mockImplementation(async () => ({
      ...t.viewOf(),
      game: { phase: { kind: 'window', played, alibis: [], deadline } },
    }))
    t.room.start()
    await advance(0)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
    await advance(WINDOW_POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    await advance(WINDOW_POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
    // Past the deadline: back to the normal poll.
    await advance(WINDOW_POLL_MS * 3)
    expect(t.fetchView).toHaveBeenCalledTimes(4)
    await advance(POLL_MS - WINDOW_POLL_MS * 2 - 1)
    expect(t.fetchView).toHaveBeenCalledTimes(4)
    await advance(1)
    expect(t.fetchView).toHaveBeenCalledTimes(5)
  })

  test('a subscribed channel keeps the normal poll during a window', async () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c1', kind: 'burgle' } }
    t.fetchView.mockImplementation(async () => ({
      ...t.viewOf(),
      game: { phase: { kind: 'window', played, alibis: [], deadline: Date.now() + 5_000 } },
    }))
    t.room.start()
    await advance(0)
    t.channel().onStatus('SUBSCRIBED')
    await advance(REFETCH_DEBOUNCE_MS)
    const fetched = t.fetchView.mock.calls.length
    await advance(WINDOW_POLL_MS * 3)
    expect(t.fetchView).toHaveBeenCalledTimes(fetched)
  })

  test('polls fast while a choice is open without a channel', async () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c1', kind: 'burn' }, target: 'owl' }
    const choices = [{ seat: 'owl', kind: 'cards' as const, count: 3, own: false, answered: false }]
    t.fetchView.mockImplementation(async () => ({
      ...t.viewOf(),
      game: {
        phase: {
          kind: 'choice',
          played,
          strike: { seat: 'fox', target: 'owl' },
          choices,
          deadline: Date.now() + 10_000,
        },
      },
    }))
    t.room.start()
    await advance(0)
    await advance(WINDOW_POLL_MS * 3)
    expect(t.fetchView).toHaveBeenCalledTimes(4)
  })

  test('a channel that drops during a window goes back to the fast poll at once', async () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c1', kind: 'burgle' } }
    t.fetchView.mockImplementation(async () => ({
      ...t.viewOf(),
      game: { phase: { kind: 'window', played, alibis: [], deadline: Date.now() + 20_000 } },
    }))
    t.room.start()
    await advance(0)
    t.channel().onStatus('SUBSCRIBED')
    await advance(REFETCH_DEBOUNCE_MS)
    const fetched = t.fetchView.mock.calls.length
    await advance(WINDOW_POLL_MS * 2)
    expect(t.fetchView).toHaveBeenCalledTimes(fetched)

    t.channel().onStatus('CHANNEL_ERROR')
    await advance(WINDOW_POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(fetched + 1)
    await advance(WINDOW_POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(fetched + 2)
  })

  test('a channel that drops outside a countdown keeps the normal poll', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.channel().onStatus('SUBSCRIBED')
    await advance(REFETCH_DEBOUNCE_MS)
    const fetched = t.fetchView.mock.calls.length
    t.channel().onStatus('CLOSED')
    await advance(WINDOW_POLL_MS * 3)
    expect(t.fetchView).toHaveBeenCalledTimes(fetched)
  })

  test('tells listeners about a new view', async () => {
    const t = setup()
    const listener = vi.fn()
    t.room.listen(listener)
    t.room.start()
    await advance(0)
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ view: t.viewOf() }))
  })
})

describe('broadcast hints', () => {
  test('a burst of higher versions causes one debounced fetch', async () => {
    const t = setup()
    t.room.start()
    await advance(HINT_GAP_MS)
    t.server.version = 4
    for (const version of [2, 3, 4]) t.channel().onVersion({ version })
    await advance(REFETCH_DEBOUNCE_MS - 1)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    expect(t.room.getState().view?.version).toBe(4)
  })

  test('a hint fetch starts at least 1 s after the last fetch began', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    let version = 1
    const fetchTimes = [Date.now()]
    t.fetchView.mockImplementation(async () => {
      fetchTimes.push(Date.now())
      return t.viewOf()
    })
    for (let step = 0; step < 50; step++) {
      t.server.version = ++version
      t.channel().onVersion({ version })
      await advance(100)
    }
    expect(fetchTimes.length).toBeGreaterThan(2)
    for (let i = 1; i < fetchTimes.length; i++) {
      expect(fetchTimes[i] - fetchTimes[i - 1]).toBeGreaterThanOrEqual(HINT_GAP_MS)
    }
  })

  test('replies from heartbeat, tick or actions are not held back by the hint gap', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.server.version = 2
    t.channel().onVersion({ version: 2 })
    t.room.noteVersion(2)
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    t.server.version = 3
    await advance(HEARTBEAT_MS - REFETCH_DEBOUNCE_MS)
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
    expect(t.room.getState().view?.version).toBe(3)
  })

  test('a version that is not newer, or a malformed payload, fetches nothing', async () => {
    const t = setup({ version: 3 })
    t.room.start()
    await advance(0)
    for (const payload of [{ version: 3 }, { version: 2 }, { version: '9' }, null, 'x']) {
      t.channel().onVersion(payload)
    }
    await advance(1000)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
  })

  test('never keeps the broadcast number: a forged one costs one fetch only', async () => {
    const t = setup({ version: 3 })
    t.room.start()
    await advance(0)
    t.channel().onVersion({ version: 1e9 })
    await advance(HINT_GAP_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    expect(t.room.getState().view?.version).toBe(3)
    t.server.version = 4
    t.channel().onVersion({ version: 4 })
    await advance(HINT_GAP_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
    expect(t.room.getState().view?.version).toBe(4)
  })

  test('a hint during a fetch refetches once afterwards if it is still newer', async () => {
    const t = setup({ version: 1 })
    let release = () => {}
    t.room.start()
    await advance(0)
    t.fetchView.mockImplementationOnce(
      () => new Promise<LiveView>((resolve) => (release = () => resolve(t.viewOf()))),
    )
    t.channel().onVersion({ version: 2 })
    await advance(HINT_GAP_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    t.channel().onVersion({ version: 3 })
    t.channel().onVersion({ version: 4 })
    t.server.version = 3
    release()
    await advance(HINT_GAP_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
    await advance(HINT_GAP_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
  })

  test('a hint already covered by the fetch in flight costs nothing more', async () => {
    const t = setup({ version: 1 })
    let release = () => {}
    t.room.start()
    await advance(0)
    t.fetchView.mockImplementationOnce(
      () => new Promise<LiveView>((resolve) => (release = () => resolve(t.viewOf()))),
    )
    t.room.refresh()
    await advance(REFETCH_DEBOUNCE_MS)
    t.channel().onVersion({ version: 2 })
    t.server.version = 2
    release()
    await advance(1000)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
  })
})

describe('channel status', () => {
  test('refetches when the channel subscribes, since broadcasts were missed while it was down', async () => {
    const t = setup()
    t.room.start()
    expect(t.room.getState().channel).toBe('connecting')
    await advance(0)
    t.channel().onStatus('SUBSCRIBED')
    expect(t.room.getState().channel).toBe('SUBSCRIBED')
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
  })

  test('falls back to polls and heartbeats while the channel is down', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.channel().onStatus('CHANNEL_ERROR')
    expect(t.room.getState().channel).toBe('CHANNEL_ERROR')
    t.server.version = 2
    await advance(HEARTBEAT_MS + REFETCH_DEBOUNCE_MS)
    expect(t.room.getState().view?.version).toBe(2)
    await advance(POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(3)
  })

  test('works without Realtime configured', async () => {
    const fetchView = vi.fn(async (): Promise<LiveView> => ({
      version: 1,
      serverNow: 0,
      room: { id: 'r1' },
      game: null,
    }))
    const room = createLiveRoom({
      fetchView,
      tick: async () => ({ version: 1 }),
      heartbeat: async () => null,
      subscribe: null,
      visibility: null,
    })
    room.start()
    await advance(POLL_MS)
    expect(room.getState().channel).toBe('off')
    expect(fetchView).toHaveBeenCalledTimes(2)
    room.stop()
  })
})

describe('moving to another room', () => {
  test('opens the channel of the room the first view names', async () => {
    const t = setup({ room: 'r7' })
    t.room.start()
    expect(t.subscribe).not.toHaveBeenCalled()
    await advance(0)
    expect(t.subscribe).toHaveBeenCalledOnce()
    expect(t.subscribe).toHaveBeenCalledWith('r7', expect.anything())
    await advance(POLL_MS)
    expect(t.subscribe).toHaveBeenCalledOnce()
  })

  test('shows the new room though its version is lower, and changes channels', async () => {
    const t = setup({ version: 500 })
    t.room.start()
    await advance(0)
    t.channel().onStatus('SUBSCRIBED')
    await advance(REFETCH_DEBOUNCE_MS)

    t.server.room = 'r2'
    t.server.version = 1
    t.room.refresh()
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.room.getState()).toMatchObject({
      view: { version: 1, room: { id: 'r2' } },
      channel: 'connecting',
    })
    expect(t.unsubscribe).toHaveBeenCalledOnce()
    expect(t.subscribe.mock.calls.map(([id]) => id)).toEqual(['r1', 'r2'])

    // A new room counts from its own version, not from the old one's.
    t.server.version = 2
    t.channel().onVersion({ version: 2 })
    await advance(HINT_GAP_MS)
    expect(t.room.getState().view?.version).toBe(2)
  })

  test('keeps its channel when a server from before rooms names none', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.fetchView.mockResolvedValueOnce({ ...t.viewOf(), room: {} as LiveView['room'] })
    await advance(POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    expect(t.subscribe).toHaveBeenCalledOnce()
    expect(t.unsubscribe).not.toHaveBeenCalled()
  })

  test('ignores what the old channel still says', async () => {
    const t = setup({ version: 500 })
    t.room.start()
    await advance(0)
    t.server.room = 'r2'
    t.server.version = 1
    t.room.refresh()
    await advance(HINT_GAP_MS)
    const fetches = t.fetchView.mock.calls.length
    const [old, now] = t.channels
    now.onStatus('SUBSCRIBED')
    await advance(REFETCH_DEBOUNCE_MS)
    old.onStatus('CLOSED')
    old.onVersion({ version: 501 })
    await advance(HINT_GAP_MS)
    expect(t.room.getState().channel).toBe('SUBSCRIBED')
    expect(t.fetchView).toHaveBeenCalledTimes(fetches + 1)
  })
})

describe('other responses', () => {
  test('a heartbeat every 5 s, refetching when it reports a newer version', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    await advance(HEARTBEAT_MS)
    expect(t.heartbeat).toHaveBeenCalledTimes(1)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
    t.server.version = 2
    await advance(HEARTBEAT_MS + REFETCH_DEBOUNCE_MS)
    expect(t.heartbeat).toHaveBeenCalledTimes(2)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
  })

  test('a heartbeat without a token sends nothing back', async () => {
    const t = setup({ token: false })
    t.room.start()
    await advance(HEARTBEAT_MS * 2)
    expect(t.heartbeat).toHaveBeenCalledTimes(2)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
  })

  test('noteVersion refetches only for a newer version', async () => {
    const t = setup({ version: 2 })
    t.room.start()
    await advance(0)
    t.room.noteVersion(2)
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(1)
    t.server.version = 3
    t.room.noteVersion(3)
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
  })
})

describe('ticks and the clock', () => {
  test('corrects the countdown clock with serverNow', async () => {
    const t = setup({ skew: 10_000 })
    t.room.start()
    await advance(0)
    expect(t.room.serverNow()).toBe(Date.now() + 10_000)
  })

  test('takes the clock offset at the midpoint of a slow fetch', async () => {
    const t = setup()
    const skew = 10_000
    t.fetchView.mockImplementation(async () => {
      const midpoint = Date.now() + 200
      await new Promise((resolve) => setTimeout(resolve, 400))
      return { version: 1, serverNow: midpoint + skew, room: { id: 'r1' }, game: null }
    })
    t.room.start()
    await advance(400)
    expect(t.room.getState().view).not.toBeNull()
    expect(t.room.serverNow()).toBe(Date.now() + skew)
  })

  test('ticks 250 ms after the deadline by the server clock, then refetches', async () => {
    const t = setup({ skew: 10_000 })
    t.server.deadline = Date.now() + 10_000 + 3_000
    t.room.start()
    await advance(0)
    expect(deadlineOf(t.room.getState().view)).toBe(t.server.deadline)
    t.tick.mockImplementationOnce(async () => {
      t.server.version = 2
      t.server.deadline = null
      return { version: 2 }
    })
    await advance(3_000 + TICK_DELAY_MS - 1)
    expect(t.tick).not.toHaveBeenCalled()
    await advance(1)
    expect(t.tick).toHaveBeenCalledOnce()
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.room.getState().view?.version).toBe(2)
    await advance(5_000)
    expect(t.tick).toHaveBeenCalledOnce()
  })

  test('ticks when a kitty is due to move, then again at the deadline that is left', async () => {
    const t = setup()
    const start = Date.now()
    const phase = (kitty: object) => ({
      version: t.server.version,
      serverNow: Date.now(),
      room: { id: 'r1' },
      game: { phase: { kind: 'play' as const, deadline: start + 60_000, ...kitty } },
    })
    t.fetchView.mockImplementation(async () =>
      phase(t.server.version === 1 ? { kittyAt: start + 10_000 } : {}),
    )
    t.tick.mockImplementationOnce(async () => {
      t.server.version = 2
      return { version: 2 }
    })
    t.room.start()
    await advance(10_000 + TICK_DELAY_MS - 1)
    expect(t.tick).not.toHaveBeenCalled()
    await advance(1)
    expect(t.tick).toHaveBeenCalledOnce()
    await advance(REFETCH_DEBOUNCE_MS)
    expect(deadlineOf(t.room.getState().view)).toBe(start + 60_000)
    await advance(60_000)
    expect(t.tick.mock.calls.length).toBeGreaterThan(1)
  })

  test('retries a tick once, 1 s later, when the version did not change', async () => {
    const t = setup()
    t.server.deadline = Date.now() + 1_000
    t.room.start()
    await advance(1_000 + TICK_DELAY_MS)
    expect(t.tick).toHaveBeenCalledTimes(1)
    await advance(TICK_RETRY_MS)
    expect(t.tick).toHaveBeenCalledTimes(2)
    await advance(POLL_MS)
    expect(t.tick).toHaveBeenCalledTimes(2)
  })

  test('retries once after a failed tick', async () => {
    const t = setup()
    t.server.deadline = Date.now() + 1_000
    t.tick.mockRejectedValueOnce(new Error('offline'))
    t.room.start()
    await advance(1_000 + TICK_DELAY_MS + TICK_RETRY_MS)
    expect(t.tick).toHaveBeenCalledTimes(2)
    expect(t.onError).toHaveBeenCalledOnce()
  })

  test('ticks at once for a deadline that has already passed, but only once per deadline', async () => {
    const t = setup()
    t.server.deadline = Date.now() - 5_000
    t.room.start()
    await advance(0)
    expect(t.tick).toHaveBeenCalledTimes(1)
    await advance(TICK_RETRY_MS)
    expect(t.tick).toHaveBeenCalledTimes(2)
    await advance(POLL_MS * 2)
    expect(t.tick).toHaveBeenCalledTimes(2)
  })

  test('a tick in flight does not retry once a new view brings another deadline', async () => {
    const t = setup()
    t.server.deadline = Date.now() + 1_000
    let release = () => {}
    t.tick.mockImplementationOnce(
      () => new Promise<VersionReply>((resolve) => (release = () => resolve({ version: 1 }))),
    )
    t.room.start()
    await advance(1_000 + TICK_DELAY_MS)
    expect(t.tick).toHaveBeenCalledTimes(1)
    const second = Date.now() + 10_000
    t.server.deadline = second
    t.room.refresh()
    await advance(REFETCH_DEBOUNCE_MS)
    expect(deadlineOf(t.room.getState().view)).toBe(t.server.deadline)
    expect(t.room.getState().view?.version).toBe(1)
    release()
    await advance(TICK_RETRY_MS)
    expect(t.tick).toHaveBeenCalledTimes(1)
    await advance(second - Date.now() + TICK_DELAY_MS)
    expect(t.tick).toHaveBeenCalledTimes(2)
  })

  test('a new deadline replaces the pending tick', async () => {
    const t = setup()
    t.server.deadline = Date.now() + 10_000
    t.room.start()
    await advance(0)
    t.server.version = 2
    t.server.deadline = Date.now() + 2_000
    t.room.noteVersion(2)
    await advance(2_000 + TICK_DELAY_MS)
    expect(t.tick).toHaveBeenCalledTimes(1)
    t.server.deadline = null
    t.server.version = 3
    t.room.noteVersion(3)
    await advance(20_000)
    expect(t.tick).toHaveBeenCalledTimes(1)
  })
})

describe('hidden tab', () => {
  test('pauses the view poll after a while but keeps the heartbeat', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.setHidden(true)
    await advance(HIDDEN_PAUSE_MS)
    const fetches = t.fetchView.mock.calls.length
    const beats = t.heartbeat.mock.calls.length
    t.server.version = 2
    t.channel().onVersion({ version: 2 })
    await advance(POLL_MS * 4)
    expect(t.fetchView).toHaveBeenCalledTimes(fetches)
    expect(t.heartbeat.mock.calls.length).toBeGreaterThanOrEqual(beats + 12)
  })

  test('fetches the view at once when shown again, and polls again', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.setHidden(true)
    await advance(HIDDEN_PAUSE_MS + POLL_MS * 2)
    const fetches = t.fetchView.mock.calls.length
    t.server.version = 9
    t.setHidden(false)
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(fetches + 1)
    expect(t.room.getState().view?.version).toBe(9)
    await advance(POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(fetches + 2)
  })

  test('starting while already hidden pauses the poll after 30 s', async () => {
    const t = setup()
    t.setHidden(true)
    t.room.start()
    await advance(HIDDEN_PAUSE_MS + 1)
    const fetches = t.fetchView.mock.calls.length
    await advance(POLL_MS * 4)
    expect(t.fetchView).toHaveBeenCalledTimes(fetches)
    expect(t.heartbeat.mock.calls.length).toBeGreaterThanOrEqual(18)
  })

  test('showing the tab sends a heartbeat at once, then every 5 s again', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.setHidden(true)
    await advance(HIDDEN_PAUSE_MS + 2_000)
    const beats = t.heartbeat.mock.calls.length
    t.setHidden(false)
    expect(t.heartbeat).toHaveBeenCalledTimes(beats + 1)
    await advance(HEARTBEAT_MS - 1)
    expect(t.heartbeat).toHaveBeenCalledTimes(beats + 1)
    await advance(1)
    expect(t.heartbeat).toHaveBeenCalledTimes(beats + 2)
  })

  test('a short hide keeps polling', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.setHidden(true)
    await advance(POLL_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    t.setHidden(false)
    await advance(HIDDEN_PAUSE_MS)
    expect(t.fetchView.mock.calls.length).toBeGreaterThanOrEqual(4)
  })
})

describe('hidden flag on requests', () => {
  function wired() {
    let hidden = false
    let listener = () => {}
    const sent: { path: string; hidden: boolean }[] = []
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      sent.push({ path: String(url), hidden: headers[HIDDEN_HEADER] === '1' })
      const body = String(url).endsWith('/view')
        ? { version: 1, serverNow: Date.now(), room: { id: 'r1' }, game: null }
        : { version: 1 }
      return new Response(JSON.stringify(body), { status: 200 })
    })
    const api = createApi({ token: () => 'tok', hidden: () => hidden, fetchImpl })
    const room = createLiveRoom<LiveView>({
      fetchView: () => api.view<LiveView>(),
      tick: api.tick,
      heartbeat: api.heartbeat,
      subscribe: null,
      visibility: {
        hidden: () => hidden,
        onChange(next) {
          listener = next
          return () => {}
        },
      },
    })
    return {
      api,
      room,
      sent,
      beats: () => sent.filter((s) => s.path === '/api/heartbeat'),
      setHidden(value: boolean) {
        hidden = value
        listener()
      },
    }
  }

  test('marks requests sent while hidden, and not those sent while shown', async () => {
    const w = wired()
    w.room.start()
    await advance(HEARTBEAT_MS)
    expect(w.sent.length).toBeGreaterThanOrEqual(2)
    expect(w.sent.every((s) => !s.hidden)).toBe(true)

    w.setHidden(true)
    const from = w.sent.length
    await advance(HEARTBEAT_MS * 3)
    await w.api.action({ type: 'play', cardId: 'c1' })
    const hidden = w.sent.slice(from)
    expect(hidden.filter((s) => s.path === '/api/heartbeat')).toHaveLength(3)
    expect(hidden.every((s) => s.hidden)).toBe(true)
  })

  test('hidden, shown, hidden: the shown heartbeat goes at once and unmarked', async () => {
    const w = wired()
    w.room.start()
    await advance(0)
    w.setHidden(true)
    await advance(HEARTBEAT_MS * 2)
    expect(w.beats().map((b) => b.hidden)).toEqual([true, true])

    w.setHidden(false)
    await advance(0)
    expect(w.beats().map((b) => b.hidden)).toEqual([true, true, false])

    w.setHidden(true)
    await advance(HEARTBEAT_MS * 2)
    expect(w.beats().map((b) => b.hidden)).toEqual([true, true, false, true, true])
    w.room.stop()
  })
})

test('the heartbeat marks a player back before a window closes', () => {
  expect(HEARTBEAT_MS).toBeLessThan(DEFAULT_GAME_CONFIG.windowMs)
})

test('stop clears every timer and leaves the channel', async () => {
  const t = setup()
  t.server.deadline = Date.now() + 1_000
  t.room.start()
  await advance(0)
  t.room.stop()
  expect(t.unsubscribe).toHaveBeenCalledOnce()
  expect(t.room.getState().channel).toBe('off')
  await advance(POLL_MS * 3)
  expect(t.fetchView).toHaveBeenCalledTimes(1)
  expect(t.heartbeat).not.toHaveBeenCalled()
  expect(t.tick).not.toHaveBeenCalled()
  t.channel().onVersion({ version: 5 })
  await advance(1000)
  expect(t.fetchView).toHaveBeenCalledTimes(1)
})

describe('restart', () => {
  test('events from the first subscription are ignored after stop and start', async () => {
    const t = setup()
    t.room.start()
    await advance(0)
    t.room.stop()
    t.room.start()
    await advance(0)
    const [first, second] = t.channels
    second.onStatus('SUBSCRIBED')
    expect(t.room.getState().channel).toBe('SUBSCRIBED')
    first.onStatus('CLOSED')
    expect(t.room.getState().channel).toBe('SUBSCRIBED')
    await advance(HINT_GAP_MS)
    const fetches = t.fetchView.mock.calls.length
    t.server.version = 5
    first.onVersion({ version: 5 })
    await advance(HINT_GAP_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(fetches)
  })

  test('a fetch in flight across stop and start is dropped, and the new start fetches', async () => {
    const t = setup({ version: 1 })
    const releases: (() => void)[] = []
    const hang = (version: number) => () =>
      new Promise<LiveView>((resolve) => releases.push(() => resolve({ ...t.viewOf(), version })))
    t.fetchView.mockImplementationOnce(hang(7)).mockImplementationOnce(hang(1))
    t.room.start()
    await advance(0)
    t.room.stop()
    t.room.start()
    await advance(0)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    releases[0]()
    await advance(0)
    expect(t.room.getState().view).toBeNull()
    t.room.refresh()
    await advance(REFETCH_DEBOUNCE_MS)
    expect(t.fetchView).toHaveBeenCalledTimes(2)
    releases[1]()
    await advance(0)
    expect(t.room.getState().view?.version).toBe(1)
  })
})

test('stopping forgets the room, so the next one never shows it first', async () => {
  const t = setup()
  t.room.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(t.room.getState().view?.room.id).toBe('r1')
  t.room.stop()
  expect(t.room.getState()).toEqual({ view: null, channel: 'off', error: null })
  t.server.room = 'r2'
  t.room.start()
  expect(t.room.getState().view).toBeNull()
  await vi.advanceTimersByTimeAsync(0)
  expect(t.room.getState().view?.room.id).toBe('r2')
  t.room.stop()
})
