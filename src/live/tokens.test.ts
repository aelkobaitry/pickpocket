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
