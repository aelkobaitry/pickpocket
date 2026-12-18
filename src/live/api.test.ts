import { expect, test, vi } from 'vitest'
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
