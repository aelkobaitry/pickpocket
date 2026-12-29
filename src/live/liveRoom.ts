import type { PhaseView } from '../game/index.js'
import { pageHidden } from './api.js'
import type { VersionReply } from './protocol.js'

export const POLL_MS = 15_000
export const WINDOW_POLL_MS = 1_200
export const FIRST_VIEW_RETRY_MS = 5_000
export const HEARTBEAT_MS = 5_000
export const TICK_DELAY_MS = 250
export const TICK_RETRY_MS = 1_000
export const REFETCH_DEBOUNCE_MS = 100
export const HINT_GAP_MS = 1_000
export const HIDDEN_PAUSE_MS = 30_000

export interface LiveView {
  version: number
  serverNow: number
  room: { id: string }
  game: { phase: PhaseView } | null
}

export type { VersionReply }

export type ChannelStatus =
  'off' | 'connecting' | 'SUBSCRIBED' | 'TIMED_OUT' | 'CLOSED' | 'CHANNEL_ERROR'

export interface ChannelHandlers {
  onVersion(payload: unknown): void
  onStatus(status: Exclude<ChannelStatus, 'off' | 'connecting'>): void
}

export type Subscribe = (roomId: string, handlers: ChannelHandlers) => () => void

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(id: unknown): void
}

export interface Visibility {
  hidden(): boolean
  onChange(listener: () => void): () => void
}

export interface LiveRoomOptions<V extends LiveView> {
  fetchView(): Promise<V>
  tick(): Promise<VersionReply>
  // Resolves null when there is no token to send yet.
  heartbeat(): Promise<VersionReply | null>
  // Null when Realtime isn't configured: the room then lives on polls and heartbeats.
  subscribe: Subscribe | null
  now?: () => number
  timers?: Timers
  visibility?: Visibility | null
  onError?: (error: unknown) => void
}

export interface LiveState<V> {
  view: V | null
  channel: ChannelStatus
  // Why the last view fetch failed; null once a fetch succeeds.
  error: unknown
}

export interface LiveRoom<V> {
  start(): void
  stop(): void
  getState(): LiveState<V>
  listen(listener: (state: LiveState<V>) => void): () => void
  // The server's clock, for countdowns to a phase deadline.
  serverNow(): number
  // Every other response (join, action, start, leave) reports its version here.
  noteVersion(version: number): void
  refresh(): void
}

// When the game next needs a tick: a kitty's move or, with none due, the phase's deadline.
export function deadlineOf(view: LiveView | null): number | null {
  const phase = view?.game?.phase
  return phase && 'deadline' in phase ? (phase.kittyAt ?? phase.deadline) : null
}

export const defaultTimers: Timers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
}

export function documentVisibility(): Visibility | null {
  if (typeof document === 'undefined') return null
  return {
    hidden: pageHidden,
    onChange(listener) {
      document.addEventListener('visibilitychange', listener)
      return () => document.removeEventListener('visibilitychange', listener)
    },
  }
}

export class Timer {
  private id: unknown = null
  private readonly timers: Timers

  constructor(timers: Timers) {
    this.timers = timers
  }

  get pending(): boolean {
    return this.id !== null
  }

  set(ms: number, callback: () => void): void {
    this.clear()
    this.id = this.timers.setTimeout(() => {
      this.id = null
      callback()
    }, ms)
  }

  clear(): void {
    if (this.id === null) return
    this.timers.clearTimeout(this.id)
    this.id = null
  }
}

export function createLiveRoom<V extends LiveView>(options: LiveRoomOptions<V>): LiveRoom<V> {
  const now = options.now ?? Date.now
  const timers = options.timers ?? defaultTimers
  const visibility = options.visibility === undefined ? documentVisibility() : options.visibility
  const onError = options.onError ?? (() => {})

  const debounce = new Timer(timers)
  const poll = new Timer(timers)
  const beat = new Timer(timers)
  const tickTimer = new Timer(timers)
  const hideTimer = new Timer(timers)
  const listeners = new Set<(state: LiveState<V>) => void>()

  let state: LiveState<V> = { view: null, channel: 'off', error: null }
  let offset = 0
  let running = false
  // React StrictMode starts, stops and starts again; replies from the first run must not count.
  let generation = 0
  let fetching = false
  let paused = false
  // SUBSCRIBED, showing the tab and refresh() set Infinity to force a fetch.
  let wantedDuringFetch = -Infinity
  let replyWantedDuringFetch = false
  let lastFetchAt = -Infinity
  let debounceAt = Infinity
  let tickDeadline: number | null = null
  // The room whose channel is open, and how to leave it.
  let followed: { id: string; leave: () => void } | null = null
  let cleanups: (() => void)[] = []

  const shown = () => state.view?.version ?? -Infinity
  const current = (gen: number) => running && gen === generation
  const serverNow = () => now() + offset

  // Without broadcasts, a cancel card played elsewhere would show only on the next poll, after the 7 s
  // window may have closed; a choice has everyone waiting on the pickers the same way.
  function pollDelay(): number {
    // Nothing to show yet, and no channel to say when the server is back.
    if (!state.view) return FIRST_VIEW_RETRY_MS
    const phase = state.view?.game?.phase
    const timed = phase?.kind === 'window' || phase?.kind === 'choice'
    const open = timed && phase.deadline > serverNow()
    return open && state.channel !== 'SUBSCRIBED' ? WINDOW_POLL_MS : POLL_MS
  }

  function emit(next: Partial<LiveState<V>>): void {
    state = { ...state, ...next }
    for (const listener of listeners) listener(state)
  }

  // Anyone with the publishable key can send a broadcast, so it is only a hint: its number is
  // never kept (only a view response sets the shown version) and forged floods stay rate-limited.
  function want(version = Infinity, hint = false): void {
    if (!running || paused || version <= shown()) return
    if (fetching) {
      wantedDuringFetch = Math.max(wantedDuringFetch, version)
      if (!hint) replyWantedDuringFetch = true
      return
    }
    const delay = hint
      ? Math.max(REFETCH_DEBOUNCE_MS, lastFetchAt + HINT_GAP_MS - now())
      : REFETCH_DEBOUNCE_MS
    if (debounce.pending && debounceAt <= now() + delay) return
    debounceAt = now() + delay
    debounce.set(delay, load)
  }

  function load(): void {
    if (!running || fetching) return
    debounce.clear()
    poll.clear()
    fetching = true
    wantedDuringFetch = -Infinity
    replyWantedDuringFetch = false
    const gen = generation
    const sentAt = now()
    lastFetchAt = sentAt
    options
      .fetchView()
      .then((view) => {
        if (!current(gen)) return
        // Each room counts its own versions, so only two views of one room compare.
        if (view.room.id === state.view?.room.id && view.version < shown()) {
          if (state.error !== null) emit({ error: null })
          return
        }
        offset = view.serverNow - (sentAt + now()) / 2
        emit({ view, error: null })
        follow(view.room.id)
        scheduleTick()
      })
      .catch((error: unknown) => {
        if (current(gen)) emit({ error })
        onError(error)
      })
      .finally(() => {
        if (!current(gen)) return
        fetching = false
        if (!paused) poll.set(pollDelay(), load)
        want(wantedDuringFetch, !replyWantedDuringFetch)
      })
  }

  function follow(id: string): void {
    // After a rollback, a server from before rooms names none: the open channel is still the right one.
    if (!options.subscribe || !id || followed?.id === id) return
    followed?.leave()
    const mine = { id, leave: () => {} }
    followed = mine
    emit({ channel: 'connecting' })
    const live = () => followed === mine
    mine.leave = options.subscribe(id, {
      onVersion: (payload) => {
        const version = (payload as { version?: unknown } | null)?.version
        if (live() && typeof version === 'number' && Number.isFinite(version)) want(version, true)
      },
      onStatus: (status) => {
        if (!live()) return
        const was = state.channel
        emit({ channel: status })
        // Broadcasts sent while the channel was down are lost.
        if (status === 'SUBSCRIBED') want()
        // The poll set while subscribed is the slow one, too slow for an open countdown.
        else if (was === 'SUBSCRIBED' && pollDelay() === WINDOW_POLL_MS) {
          if (!fetching && !paused) poll.set(pollDelay(), load)
        }
      },
    })
  }

  function noteVersion(version: number): void {
    if (Number.isFinite(version)) want(version)
  }

  function scheduleTick(): void {
    const deadline = deadlineOf(state.view)
    if (deadline === tickDeadline) return
    tickDeadline = deadline
    tickTimer.clear()
    if (deadline === null) return
    tickTimer.set(Math.max(0, deadline - serverNow() + TICK_DELAY_MS), () => sendTick(deadline, 0))
  }

  // One tick after the deadline settles it; the retry covers a tick that reached a server whose
  // clock was slightly behind, so advance didn't see the deadline as passed yet.
  function sendTick(deadline: number, retries: number): void {
    const before = shown()
    const gen = generation
    const retry = () => {
      if (retries > 0 || tickDeadline !== deadline || serverNow() < deadline) return
      tickTimer.set(TICK_RETRY_MS, () => sendTick(deadline, retries + 1))
    }
    options
      .tick()
      .then((reply) => {
        if (!current(gen)) return
        if (reply.version > before) noteVersion(reply.version)
        else retry()
      })
      .catch((error) => {
        onError(error)
        if (current(gen)) retry()
      })
  }

  function heartbeat(): void {
    const gen = generation
    options
      .heartbeat()
      .then((reply) => {
        if (reply && current(gen)) noteVersion(reply.version)
      })
      .catch(onError)
      .finally(() => {
        if (current(gen)) beat.set(HEARTBEAT_MS, heartbeat)
      })
  }

  // A hidden tab keeps its heartbeat so it doesn't lose its seat, but stops polling the view.
  function onVisibility(): void {
    if (visibility!.hidden()) {
      hideTimer.set(HIDDEN_PAUSE_MS, () => {
        paused = true
        poll.clear()
        debounce.clear()
      })
      return
    }
    hideTimer.clear()
    paused = false
    // Requests from the hidden tab left an engine-away seat marked; this one, sent visible, clears it.
    beat.clear()
    heartbeat()
    want()
  }

  return {
    start() {
      if (running) return
      running = true
      generation++
      if (options.subscribe) emit({ channel: 'connecting' })
      if (visibility) {
        cleanups.push(visibility.onChange(onVisibility))
        if (visibility.hidden()) onVisibility()
      }
      load()
      beat.set(HEARTBEAT_MS, heartbeat)
    },
    stop() {
      if (!running) return
      running = false
      generation++
      fetching = false
      for (const timer of [debounce, poll, beat, tickTimer, hideTimer]) timer.clear()
      for (const cleanup of cleanups) cleanup()
      cleanups = []
      followed?.leave()
      followed = null
      tickDeadline = null
      paused = false
      // The next start may be for another room, which must not show this one first.
      emit({ view: null, channel: 'off', error: null })
    },
    getState: () => state,
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    serverNow,
    noteVersion,
    refresh: () => want(),
  }
}
