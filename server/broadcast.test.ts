import { afterEach, describe, expect, test, vi } from 'vitest'
import { broadcastConfig, broadcastVersion, postVersion } from './broadcast.js'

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

describe('postVersion', () => {
  test("posts only the version, to the room's own channel", async () => {
    const fetchImpl = fakeFetch(new Response(null, { status: 202 }))
    await postVersion('r1', 42, config, fetchImpl)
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

  test('throws on an error status', async () => {
    await expect(
      postVersion('r1', 1, config, fakeFetch(new Response('no', { status: 401 }))),
    ).rejects.toThrow('broadcast answered 401')
  })

  test('gives up after the timeout', async () => {
    const hanging = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
        }),
    )
    await expect(postVersion('r1', 1, config, hanging, 20)).rejects.toThrow()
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
