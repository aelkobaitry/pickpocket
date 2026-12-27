import { describe, expect, it } from 'vitest'
import { ApiError } from './errors.js'
import { serve } from './http.js'
import type { ApiInput } from './http.js'

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request('https://example.test/api/x', { method: 'POST', body, headers })

describe('serve', () => {
  it('passes the parsed body and bearer token', async () => {
    let seen: ApiInput | undefined
    const res = await serve(
      post('{"nickname":"Ace"}', { authorization: 'Bearer tok' }),
      'POST',
      async (input) => {
        seen = input
        return { status: 200, body: { ok: true } }
      },
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true })
    expect(seen).toMatchObject({ token: 'tok', body: { nickname: 'Ace' }, hidden: false })
  })

  it('treats an empty body as {}', async () => {
    let seen: ApiInput | undefined
    await serve(post(''), 'POST', async (input) => {
      seen = input
      return { status: 200, body: {} }
    })
    expect(seen).toMatchObject({ token: null, body: {}, hidden: false })
  })

  it('passes what the address asks for', async () => {
    let code: string | null = null
    const request = new Request('https://example.test/api/x?code=ktrwm')
    await serve(request, 'GET', async (input) => {
      code = input.query.get('code')
      return { status: 200, body: {} }
    })
    expect(code).toBe('ktrwm')
  })

  it('reads the hidden-tab header', async () => {
    const seen: boolean[] = []
    for (const value of ['1', '0', null]) {
      await serve(
        post('', value === null ? {} : { 'x-pickpocket-hidden': value }),
        'POST',
        async (input) => {
          seen.push(input.hidden)
          return { status: 200, body: {} }
        },
      )
    }
    expect(seen).toEqual([true, false, false])
  })

  it('refuses bodies that are not JSON objects', async () => {
    for (const body of ['nope', '[]', 'null', '3']) {
      const res = await serve(post(body), 'POST', async () => ({ status: 200, body: {} }))
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'bad-request' })
    }
  })

  it('answers the wrong method with 405', async () => {
    const res = await serve(post('{}'), 'GET', async () => ({ status: 200, body: {} }))
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toBe('GET')
  })

  it('maps ApiError to its status and hides other errors', async () => {
    const known = await serve(post('{}'), 'POST', async () => {
      throw new ApiError(409, 'game-running')
    })
    expect(known.status).toBe(409)
    expect(await known.json()).toEqual({ error: 'game-running' })

    const explained = await serve(post('{}'), 'POST', async () => {
      throw new ApiError(500, 'bad-deck', 'The deck has no cards in it.')
    })
    expect(explained.status).toBe(500)
    expect(await explained.json()).toEqual({
      error: 'bad-deck',
      detail: 'The deck has no cards in it.',
    })

    const quiet = console.error
    console.error = () => {}
    try {
      const unknown = await serve(post('{}'), 'POST', async () => {
        throw new Error('secret detail')
      })
      expect(unknown.status).toBe(500)
      expect(await unknown.json()).toEqual({ error: 'server-error' })
    } finally {
      console.error = quiet
    }
  })
})
