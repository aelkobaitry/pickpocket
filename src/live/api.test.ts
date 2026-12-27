import { describe, expect, test, vi } from 'vitest'
import { ApiError, createApi } from './api.js'

function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }))
}

test('sends the token as a bearer header', async () => {
  const fetchImpl = fakeFetch(200, { version: 4 })
  const api = createApi({ token: () => 'abc', fetchImpl })
  await expect(api.tick()).resolves.toEqual({ version: 4 })
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toBe('/api/tick')
  expect(init?.method).toBe('POST')
  expect(init?.headers).toEqual({ authorization: 'Bearer abc', 'content-type': 'application/json' })
  expect(init?.body).toBe('{}')
})

test('fetches the view without a token as a watcher', async () => {
  const fetchImpl = fakeFetch(200, { version: 1 })
  const api = createApi({ token: () => null, fetchImpl })
  await api.view()
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toBe('/api/view')
  expect(init?.method).toBe('GET')
  expect(init?.headers).toEqual({})
})

test('skips the heartbeat without a token', async () => {
  const fetchImpl = fakeFetch(200, { version: 1 })
  const api = createApi({ token: () => null, fetchImpl })
  await expect(api.heartbeat()).resolves.toBeNull()
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('turns an error response into an ApiError with its code', async () => {
  const api = createApi({
    token: () => 'old',
    fetchImpl: fakeFetch(401, { error: 'unknown-token' }),
  })
  const error = await api.heartbeat()!.catch((e: unknown) => e)
  expect(error).toBeInstanceOf(ApiError)
  expect(error).toMatchObject({ status: 401, code: 'unknown-token' })
})

function store(initial: string | null) {
  let token = initial
  return {
    token: () => token,
    setToken: vi.fn((next: string | null) => {
      token = next
    }),
  }
}

test('join stores the new token, then reports the version', async () => {
  const tokens = store(null)
  const onVersion = vi.fn(() => expect(tokens.token()).toBe('fresh'))
  const reply = { token: 'fresh', you: { id: 'p1', status: 'seated' }, version: 9 }
  const fetchImpl = fakeFetch(200, reply)
  const api = createApi({ ...tokens, onVersion, fetchImpl })
  await expect(api.join('Fox', 'KTRWM')).resolves.toEqual(reply)
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toBe('/api/join')
  expect(init?.body).toBe('{"nickname":"Fox","code":"KTRWM"}')
  expect(init?.headers).toEqual({ 'content-type': 'application/json' })
  expect(tokens.setToken).toHaveBeenCalledWith('fresh')
  expect(onVersion).toHaveBeenCalledWith(9)
})

test('start, lobby and action send their bodies with the token and report the version', async () => {
  const fetchImpl = fakeFetch(200, { version: 3 })
  const onVersion = vi.fn()
  const api = createApi({ token: () => 'abc', onVersion, fetchImpl })
  await api.start()
  await api.backToLobby()
  await api.action({ type: 'play', cardId: 'c4', target: 'p2' })
  await api.action({ type: 'choose', cardIds: ['c1', 'c2'] })
  const calls = fetchImpl.mock.calls.map(([url, init]) => [url, init?.body])
  expect(calls).toEqual([
    ['/api/start', '{}'],
    ['/api/lobby', '{}'],
    ['/api/action', '{"action":{"type":"play","cardId":"c4","target":"p2"}}'],
    ['/api/action', '{"action":{"type":"choose","cardIds":["c1","c2"]}}'],
  ])
  for (const [, init] of fetchImpl.mock.calls) {
    expect(init?.headers).toMatchObject({ authorization: 'Bearer abc' })
  }
  expect(onVersion).toHaveBeenCalledTimes(4)
})

test('leave forgets the token', async () => {
  const tokens = store('abc')
  const api = createApi({ ...tokens, fetchImpl: fakeFetch(200, { version: 2 }) })
  await api.leave()
  expect(tokens.setToken).toHaveBeenCalledWith(null)
})

test('leave keeps a token another tab saved meanwhile', async () => {
  const racing = store('old')
  const fetchImpl = vi.fn<typeof fetch>(async () => {
    racing.setToken('new')
    return new Response(JSON.stringify({ version: 2 }), { status: 200 })
  })
  await createApi({ ...racing, fetchImpl }).leave()
  expect(racing.token()).toBe('new')
})

test('an unknown token is cleared, but not a newer one saved meanwhile', async () => {
  const tokens = store('old')
  const api = createApi({ ...tokens, fetchImpl: fakeFetch(401, { error: 'unknown-token' }) })
  await expect(api.start()).rejects.toMatchObject({ status: 401, code: 'unknown-token' })
  expect(tokens.setToken).toHaveBeenCalledWith(null)

  const racing = store('old')
  const fetchImpl = vi.fn<typeof fetch>(async () => {
    racing.setToken('new')
    return new Response(JSON.stringify({ error: 'unknown-token' }), { status: 401 })
  })
  await createApi({ ...racing, fetchImpl })
    .start()
    .catch(() => {})
  expect(racing.token()).toBe('new')
})

test('an unknown token is cleared by the token it was sent with', async () => {
  const clearToken = vi.fn()
  const setToken = vi.fn()
  const api = createApi({
    token: () => 'old',
    setToken,
    clearToken,
    fetchImpl: fakeFetch(401, { error: 'unknown-token' }),
  })
  await api.start().catch(() => {})
  expect(clearToken).toHaveBeenCalledWith('old')
  expect(setToken).not.toHaveBeenCalled()
})

test('other errors keep the token', async () => {
  const tokens = store('abc')
  const api = createApi({ ...tokens, fetchImpl: fakeFetch(403, { error: 'not-host' }) })
  await expect(api.start()).rejects.toMatchObject({ status: 403, code: 'not-host' })
  expect(tokens.setToken).not.toHaveBeenCalled()
})

test('create stores its token like join, and join names a room by its code', async () => {
  const tokens = store(null)
  const reply = { token: 'fresh', you: { id: 'p1', status: 'seated' }, version: 1 }
  const fetchImpl = fakeFetch(200, reply)
  const api = createApi({ ...tokens, fetchImpl })
  await expect(api.create('Fox')).resolves.toEqual(reply)
  expect(tokens.token()).toBe('fresh')
  await api.join('Fox', 'KTRWM')
  expect(fetchImpl.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body))])).toEqual([
    ['/api/create', { nickname: 'Fox', isPublic: true }],
    ['/api/join', { nickname: 'Fox', code: 'KTRWM' }],
  ])
})

test('reads the room list', async () => {
  const fetchImpl = fakeFetch(200, { rooms: [], full: false })
  const api = createApi({ token: () => null, fetchImpl })
  await expect(api.rooms()).resolves.toEqual({ rooms: [], full: false })
  expect(fetchImpl.mock.calls[0][0]).toBe('/api/rooms')
  expect(fetchImpl.mock.calls[0][1]?.method).toBe('GET')
})

test('asks for one room by its code', async () => {
  const fetchImpl = fakeFetch(200, { name: 'Fox’s room' })
  const api = createApi({ token: () => 'mine', fetchImpl })
  await api.room('K T/')
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toBe('/api/rooms?code=K%20T%2F')
  expect(init?.headers).toEqual({})
})

describe('moving to another room', () => {
  test('joins it first, then leaves the old one with the old token', async () => {
    const tokens = store('old')
    const reply = { token: 'new', you: { id: 'p2', status: 'seated' }, version: 1 }
    const fetchImpl = fakeFetch(200, reply)
    const api = createApi({ ...tokens, fetchImpl })
    await expect(api.move('Fox', 'KTRWM')).resolves.toEqual(reply)
    const sent = fetchImpl.mock.calls.map(([url, init]) => [
      url,
      new Headers(init?.headers).get('authorization'),
    ])
    expect(sent.map(([url]) => url)).toEqual(['/api/join', '/api/leave'])
    expect(sent[1][1]).toBe('Bearer old')
    expect(tokens.token()).toBe('new')
  })

  test('keeps the seat you have when the other room refuses', async () => {
    const tokens = store('old')
    const fetchImpl = fakeFetch(409, { error: 'nickname-taken' })
    const api = createApi({ ...tokens, fetchImpl })
    await expect(api.move('Fox', 'KTRWM')).rejects.toMatchObject({ code: 'nickname-taken' })
    expect(tokens.token()).toBe('old')
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  test('is done even if leaving the old one fails', async () => {
    const tokens = store('old')
    const fetchImpl = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith('join')
        ? new Response(JSON.stringify({ token: 'new', you: {}, version: 1 }))
        : new Response('{"error":"unknown-token"}', { status: 401 }),
    )
    const api = createApi({ ...tokens, fetchImpl })
    await api.move('Fox', 'KTRWM')
    expect(tokens.token()).toBe('new')
  })
})

describe('after a host removed you', () => {
  const room = { code: 'KTRWM', name: 'Fox’s room' }

  test('the token is handed over with the room it was for', async () => {
    const onRemoved = vi.fn()
    const clearToken = vi.fn()
    const fetchImpl = fakeFetch(403, { error: 'removed', room })
    const api = createApi({ token: () => 'mine', onRemoved, clearToken, fetchImpl })
    await expect(api.heartbeat()).rejects.toMatchObject({ code: 'removed' })
    expect(onRemoved).toHaveBeenCalledExactlyOnceWith('mine', room)
    expect(clearToken).not.toHaveBeenCalled()
  })

  test('a join sends the tokens from before, and a refused one removes nobody again', async () => {
    const onRemoved = vi.fn()
    const fetchImpl = fakeFetch(403, { error: 'removed', room })
    const api = createApi({ token: () => 'now', removed: () => ['old'], onRemoved, fetchImpl })
    await expect(api.join('Fox', 'KTRWM')).rejects.toMatchObject({ code: 'removed' })
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({
      nickname: 'Fox',
      code: 'KTRWM',
      removed: ['old'],
    })
    expect(onRemoved).not.toHaveBeenCalled()
  })
})
