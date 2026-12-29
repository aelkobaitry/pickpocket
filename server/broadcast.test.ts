import { afterEach, describe, expect, test, vi } from 'vitest'
import { broadcastChat, broadcastConfig, broadcastVersion, post } from './broadcast.js'

const config = { url: 'https://example.supabase.co', key: 'sb_secret_test' }

afterEach(() => vi.restoreAllMocks())

function fakeFetch(response: Response | Error) {
  return vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response
    return response
  })
}

describe('broadcastConfig', () => {
  test('uses the secret key and trims a trailing slash', () => {
    expect(
      broadcastConfig({
        SUPABASE_URL: 'https://example.supabase.co/',
        SUPABASE_SECRET_KEY: 'sb_secret_a',
        SUPABASE_SERVICE_ROLE_KEY: 'legacy',
      }),
    ).toEqual({ url: 'https://example.supabase.co', key: 'sb_secret_a' })
  })

  test('falls back to the service role key', () => {
    expect(
      broadcastConfig({
        SUPABASE_URL: 'https://x.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'legacy',
      }),
    ).toEqual({ url: 'https://x.supabase.co', key: 'legacy' })
  })

  test('is null without a url or a key', () => {
    expect(broadcastConfig({ SUPABASE_SECRET_KEY: 'k' })).toBeNull()
    expect(broadcastConfig({ SUPABASE_URL: 'https://x.supabase.co' })).toBeNull()
  })
})

describe('post', () => {
  const message = { topic: 'room:r1', event: 'version', payload: { version: 1 } }

  test("posts only the version, to the room's own channel", async () => {
    const fetchImpl = fakeFetch(new Response(null, { status: 202 }))
    await broadcastVersion('r1', 42, config, fetchImpl)
    expect(fetchImpl).toHaveBeenCalledOnce()
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://example.supabase.co/realtime/v1/api/broadcast')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ apikey: 'sb_secret_test', 'content-type': 'application/json' })
    expect(JSON.parse(init?.body as string)).toEqual({
      messages: [{ topic: 'room:r1', event: 'version', payload: { version: 42 }, private: false }],
    })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  test('posts a chat message to each reader’s own channel, in one request', async () => {
    const fetchImpl = fakeFetch(new Response(null, { status: 202 }))
    const said = { n: 3, by: 'p1', name: 'Fox', game: 1, line: 7, text: 'hi' }
    await broadcastChat(['chat:a', 'chat:b'], said, config, fetchImpl)
    expect(fetchImpl).toHaveBeenCalledOnce()
    expect(JSON.parse(fetchImpl.mock.calls[0][1]?.body as string)).toEqual({
      messages: [
        { topic: 'chat:a', event: 'chat', payload: said, private: false },
        { topic: 'chat:b', event: 'chat', payload: said, private: false },
      ],
    })
  })

  test('tries a chat message once more when it fails, and then lets it be', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const said = { n: 3, by: 'p1', name: 'Fox', game: 1, line: 7, text: 'hi' }
    const once = fakeFetch(new Response(null, { status: 202 }))
    once.mockResolvedValueOnce(new Response(null, { status: 429 }))
    await broadcastChat(['chat:a'], said, config, once)
    expect(once).toHaveBeenCalledTimes(2)
    const never = fakeFetch(new TypeError('fetch failed'))
    await expect(broadcastChat(['chat:a'], said, config, never)).resolves.toBeUndefined()
    expect(never).toHaveBeenCalledTimes(2)
  })

  test('throws on an error status', async () => {
    await expect(
      post([message], config, fakeFetch(new Response('no', { status: 401 }))),
    ).rejects.toThrow('broadcast answered 401')
  })

  test('gives up after the timeout', async () => {
    const hanging = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
        }),
    )
    await expect(post([message], config, hanging, 20)).rejects.toThrow()
  })
})

describe('broadcastVersion', () => {
  test('logs a failure without the key and never throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failing = fakeFetch(new TypeError('fetch failed'))
    await expect(broadcastVersion('r1', 7, config, failing)).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledOnce()
    expect(JSON.stringify(log.mock.calls)).not.toContain(config.key)
  })

  test('logs an error status', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await broadcastVersion('r1', 7, config, fakeFetch(new Response(null, { status: 500 })))
    expect(log.mock.calls[0].join(' ')).toContain('500')
  })

  test('does nothing without a config', async () => {
    const fetchImpl = fakeFetch(new Response(null, { status: 202 }))
    await broadcastVersion('r1', 7, null, fetchImpl)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
