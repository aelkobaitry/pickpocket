export const TOKEN_KEY = 'pickpocket.token'
export const NICKNAME_KEY = 'pickpocket.nickname'

export interface TokenStore {
  get(): string | null
  set(token: string | null): void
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

export function createTokenStore(storage: KeyValue | null = browserStorage()): TokenStore {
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
  const listeners = new Set<() => void>()
  return {
    get: () => token,
    set(next) {
      if (next === token) return
      token = next
      write(TOKEN_KEY, next)
      for (const listener of listeners) listener()
    },
    nickname: () => nickname,
    setNickname(next) {
      nickname = next
      write(NICKNAME_KEY, next)
    },
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
