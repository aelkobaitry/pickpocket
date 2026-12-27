import type { RemovedFrom } from './protocol.js'

export const TOKEN_KEY = 'pickpocket.token'
export const NICKNAME_KEY = 'pickpocket.nickname'

export const REMOVED_KEY = 'pickpocket.removed'
// Rooms don't last long enough to need more, and the server takes no more than 50.
const REMOVED_MAX = 20

export interface Removal extends RemovedFrom {
  token: string
}

export interface TokenStore {
  get(): string | null
  set(token: string | null): void
  // Forgets the token only while it is still `expected`, so a newer one saved by another tab stays.
  clear(expected: string): void
  // Forgets the token like clear, and keeps it aside: its room won't have this browser back.
  remove(token: string, room: RemovedFrom): void
  removals(): readonly Removal[]
  // The room this tab was removed from last, until it is in one again.
  removedFrom(): string | null
  // The last nickname joined with, to fill the join form after the token stops working.
  nickname(): string | null
  setNickname(nickname: string): void
  listen(listener: () => void): () => void
}

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// localStorage throws in some private modes and when storage is disabled; the token then lives
// in memory for this tab only.
export function browserStorage(): KeyValue | null {
  try {
    const storage = globalThis.localStorage
    const probe = `${TOKEN_KEY}.probe`
    storage.setItem(probe, '1')
    storage.removeItem(probe)
    return storage
  } catch {
    return null
  }
}

type Events = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export function createTokenStore(
  storage: KeyValue | null = browserStorage(),
  events: Events | null = typeof window === 'undefined' ? null : window,
): TokenStore {
  const read = (key: string) => {
    try {
      return storage?.getItem(key) || null
    } catch {
      return null
    }
  }
  const write = (key: string, value: string | null) => {
    try {
      if (value === null) storage?.removeItem(key)
      else storage?.setItem(key, value)
    } catch {
      // Kept in memory below.
    }
  }
  let token = read(TOKEN_KEY)
  let nickname = read(NICKNAME_KEY)
  let removals = readRemovals(read(REMOVED_KEY))
  let removedFrom: string | null = null
  const listeners = new Set<() => void>()
  const adopt = (next: string | null) => {
    if (next === token) return
    // Another tab may have been the one that heard it, which saves it before it drops the token.
    removedFrom = (next === null && removals.find((r) => r.token === token)?.name) || null
    token = next
    for (const listener of listeners) listener()
  }
  // Fires in the other tabs only, after one of them saves or clears the token.
  const onStorage = (event: Event) => {
    const key = (event as StorageEvent).key
    if (key === null || key === NICKNAME_KEY) nickname = read(NICKNAME_KEY)
    if (key === null || key === REMOVED_KEY) removals = readRemovals(read(REMOVED_KEY))
    if (key === null || key === TOKEN_KEY) adopt(read(TOKEN_KEY))
  }
  const clear = (expected: string) => {
    if (read(TOKEN_KEY) === expected) write(TOKEN_KEY, null)
    if (token === expected) adopt(read(TOKEN_KEY))
  }
  return {
    get: () => token,
    set(next) {
      if (next === token) return
      write(TOKEN_KEY, next)
      adopt(next)
    },
    clear,
    remove(sent, { code, name }) {
      if (!removals.some((r) => r.token === sent)) {
        removals = [...removals, { token: sent, code, name }].slice(-REMOVED_MAX)
        write(REMOVED_KEY, JSON.stringify(removals))
      }
      clear(sent)
    },
    removals: () => removals,
    removedFrom: () => removedFrom,
    nickname: () => nickname,
    setNickname(next) {
      nickname = next
      write(NICKNAME_KEY, next)
    },
    listen(listener) {
      if (listeners.size === 0) events?.addEventListener('storage', onStorage)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) events?.removeEventListener('storage', onStorage)
      }
    },
  }
}

// Another version of the game may have written it, or a person.
function readRemovals(raw: string | null): readonly Removal[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(list)) return []
    return list.filter(
      (r): r is Removal =>
        typeof r?.token === 'string' && typeof r.code === 'string' && typeof r.name === 'string',
    )
  } catch {
    return []
  }
}
