import { expect, test } from 'vitest'
import { NICKNAME_KEY, TOKEN_KEY, createTokenStore } from './tokens.js'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

test('reads the saved token and nickname on load', () => {
  const store = createTokenStore(memoryStorage({ [TOKEN_KEY]: 'abc', [NICKNAME_KEY]: 'Fox' }))
  expect(store.get()).toBe('abc')
  expect(store.nickname()).toBe('Fox')
})

test('saves and clears the token, telling listeners', () => {
  const storage = memoryStorage()
  const store = createTokenStore(storage)
  const calls: (string | null)[] = []
  store.listen(() => calls.push(store.get()))
  store.set('abc')
  expect(storage.data.get(TOKEN_KEY)).toBe('abc')
  store.set('abc')
  store.set(null)
  expect(storage.data.has(TOKEN_KEY)).toBe(false)
  expect(calls).toEqual(['abc', null])
})

test('keeps the token in memory when storage is missing or throws', () => {
  const broken = {
    getItem: () => {
      throw new Error('denied')
    },
    setItem: () => {
      throw new Error('denied')
    },
    removeItem: () => {
      throw new Error('denied')
    },
  }
  for (const storage of [null, broken]) {
    const store = createTokenStore(storage)
    expect(store.get()).toBeNull()
    store.set('abc')
    store.setNickname('Fox')
    expect(store.get()).toBe('abc')
    expect(store.nickname()).toBe('Fox')
  }
})

test('uses localStorage by default', () => {
  localStorage.setItem(TOKEN_KEY, 'saved')
  expect(createTokenStore().get()).toBe('saved')
  localStorage.clear()
})

test('clearing a stale token keeps a newer one another tab saved', () => {
  const shared = memoryStorage({ [TOKEN_KEY]: 'old' })
  const first = createTokenStore(shared, new EventTarget())
  const second = createTokenStore(shared, new EventTarget())
  second.set('new')
  first.clear('old')
  expect(shared.data.get(TOKEN_KEY)).toBe('new')
  expect(first.get()).toBe('new')
  second.clear('old')
  expect(second.get()).toBe('new')
  second.clear('new')
  expect(shared.data.has(TOKEN_KEY)).toBe(false)
  expect(second.get()).toBeNull()
  second.set('mine')
  first.set('theirs')
  second.clear('stale')
  expect(second.get()).toBe('mine')
})

test('follows token changes made in another tab while listened to', () => {
  const shared = memoryStorage({ [TOKEN_KEY]: 'old' })
  const events = new EventTarget()
  const first = createTokenStore(shared, events)
  const second = createTokenStore(shared, new EventTarget())
  const seen: (string | null)[] = []
  const stop = first.listen(() => seen.push(first.get()))
  second.set('new')
  events.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY }))
  events.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }))
  second.set(null)
  events.dispatchEvent(new StorageEvent('storage', { key: null }))
  expect(seen).toEqual(['new', null])
  stop()
  second.set('later')
  events.dispatchEvent(new StorageEvent('storage', { key: TOKEN_KEY }))
  expect(first.get()).toBeNull()
})
