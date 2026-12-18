import { afterEach, expect, test, vi } from 'vitest'
import { supabaseSubscribe } from './supabaseChannel.js'

const mocks = vi.hoisted(() => {
  const channel = {
    on: vi.fn(),
    subscribe: vi.fn(),
  }
  channel.on.mockReturnValue(channel)
  channel.subscribe.mockReturnValue(channel)
  const client = { channel: vi.fn(() => channel), removeChannel: vi.fn(async () => 'ok') }
  return { channel, client, createClient: vi.fn(() => client) }
})

vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }))

afterEach(() => vi.clearAllMocks())

test('is null without a url or a key', () => {
  expect(supabaseSubscribe({})).toBeNull()
  expect(supabaseSubscribe({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toBeNull()
  expect(supabaseSubscribe({ VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })).toBeNull()
})

test('subscribes to the public room channel with the publishable key', () => {
  const subscribe = supabaseSubscribe({
    VITE_SUPABASE_URL: 'https://x.supabase.co',
    VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
    VITE_SUPABASE_ANON_KEY: 'legacy',
  })!
  const onVersion = vi.fn()
  const onStatus = vi.fn()
  const unsubscribe = subscribe({ onVersion, onStatus })

  expect(mocks.createClient).toHaveBeenCalledWith(
    'https://x.supabase.co',
    'sb_publishable_x',
    expect.anything(),
  )
  expect(mocks.client.channel).toHaveBeenCalledWith('room:main')
  const [type, filter, handler] = mocks.channel.on.mock.calls[0] as unknown as [
    string,
    object,
    (message: { payload: unknown }) => void,
  ]
  expect(type).toBe('broadcast')
  expect(filter).toEqual({ event: 'version' })
  handler({ payload: { version: 3 } })
  expect(onVersion).toHaveBeenCalledWith({ version: 3 })

  const statusCallback = mocks.channel.subscribe.mock.calls[0][0] as (status: string) => void
  statusCallback('SUBSCRIBED')
  expect(onStatus).toHaveBeenCalledWith('SUBSCRIBED')

  unsubscribe()
  expect(mocks.client.removeChannel).toHaveBeenCalledWith(mocks.channel)
})

test('falls back to the anon key', () => {
  supabaseSubscribe({
    VITE_SUPABASE_URL: 'https://x.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon',
  })!({ onVersion: () => {}, onStatus: () => {} })
  expect(mocks.createClient).toHaveBeenCalledWith(
    'https://x.supabase.co',
    'anon',
    expect.anything(),
  )
})
