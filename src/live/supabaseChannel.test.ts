import { afterEach, expect, test, vi } from 'vitest'
import { realtimeEndpoint, supabaseChannels } from './supabaseChannel.js'

const mocks = vi.hoisted(() => {
  const channel = {
    on: vi.fn(),
    subscribe: vi.fn(),
  }
  channel.on.mockReturnValue(channel)
  channel.subscribe.mockReturnValue(channel)
  const client = {
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(async () => 'ok'),
    disconnect: vi.fn(),
  }
  const RealtimeClient = vi.fn(function () {
    return client
  })
  return { channel, client, RealtimeClient }
})

vi.mock('@supabase/realtime-js', () => ({ RealtimeClient: mocks.RealtimeClient }))

afterEach(() => vi.clearAllMocks())

const env = {
  VITE_SUPABASE_URL: 'https://x.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  VITE_SUPABASE_ANON_KEY: 'legacy',
}

const settle = () => vi.dynamicImportSettled()

function callbacks() {
  const [type, filter, onBroadcast] = mocks.channel.on.mock.calls[0] as unknown as [
    string,
    object,
    (message: { payload: unknown }) => void,
  ]
  const onSubscribe = mocks.channel.subscribe.mock.calls[0][0] as (status: string) => void
  return { type, filter, onBroadcast, onSubscribe }
}

test('is null without a url or a key', () => {
  expect(supabaseChannels({})).toBeNull()
  expect(supabaseChannels({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toBeNull()
  expect(supabaseChannels({ VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })).toBeNull()
})

test('builds the websocket endpoint as supabase-js does', () => {
  expect(realtimeEndpoint('https://x.supabase.co')).toBe('wss://x.supabase.co/realtime/v1')
  expect(realtimeEndpoint('https://x.supabase.co/')).toBe('wss://x.supabase.co/realtime/v1')
  expect(realtimeEndpoint('http://127.0.0.1:54321')).toBe('ws://127.0.0.1:54321/realtime/v1')
})

test("subscribes to the room's public channel with the publishable key", async () => {
  const onVersion = vi.fn()
  const onStatus = vi.fn()
  const unsubscribe = supabaseChannels(env)!.room('r1', { onVersion, onStatus })
  await settle()

  expect(mocks.RealtimeClient).toHaveBeenCalledOnce()
  const [endpoint, options] = mocks.RealtimeClient.mock.calls[0] as unknown as [
    string,
    { params: { apikey: string }; accessToken: () => Promise<string> },
  ]
  expect(endpoint).toBe('wss://x.supabase.co/realtime/v1')
  expect(options.params).toEqual({ apikey: 'sb_publishable_x' })
  await expect(options.accessToken()).resolves.toBe('sb_publishable_x')
  expect(mocks.client.channel).toHaveBeenCalledWith('room:r1')

  const { type, filter, onBroadcast, onSubscribe } = callbacks()
  expect(type).toBe('broadcast')
  expect(filter).toEqual({ event: 'version' })
  onBroadcast({ payload: { version: 3 } })
  expect(onVersion).toHaveBeenCalledWith({ version: 3 })
  onSubscribe('SUBSCRIBED')
  expect(onStatus).toHaveBeenCalledWith('SUBSCRIBED')

  unsubscribe()
  expect(mocks.client.removeChannel).toHaveBeenCalledWith(mocks.channel)
  await vi.waitFor(() => expect(mocks.client.disconnect).toHaveBeenCalled())
})

test('falls back to the anon key', async () => {
  supabaseChannels({
    VITE_SUPABASE_URL: 'https://x.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon',
  })!.room('r1', { onVersion: () => {}, onStatus: () => {} })
  await settle()
  expect(mocks.RealtimeClient).toHaveBeenCalledWith(
    'wss://x.supabase.co/realtime/v1',
    expect.objectContaining({ params: { apikey: 'anon' } }),
  )
})

test('reports nothing once unsubscribed, even the CLOSED that removeChannel causes', async () => {
  const onVersion = vi.fn()
  const onStatus = vi.fn()
  const unsubscribe = supabaseChannels(env)!.room('r1', { onVersion, onStatus })
  await settle()
  const { onBroadcast, onSubscribe } = callbacks()
  unsubscribe()
  onSubscribe('CLOSED')
  onBroadcast({ payload: { version: 4 } })
  expect(onStatus).not.toHaveBeenCalled()
  expect(onVersion).not.toHaveBeenCalled()
})

test('unsubscribing before the client loads never connects', async () => {
  const unsubscribe = supabaseChannels(env)!.room('r1', { onVersion: () => {}, onStatus: () => {} })
  unsubscribe()
  await settle()
  expect(mocks.RealtimeClient).not.toHaveBeenCalled()
  expect(mocks.client.removeChannel).not.toHaveBeenCalled()
})

test('one connection carries the room and the chat, and ends with the last of them', async () => {
  const channels = supabaseChannels(env)!
  const onMessage = vi.fn()
  const leaveRoom = channels.room('r1', { onVersion: () => {}, onStatus: () => {} })
  const leaveChat = channels.chat('chat:secret', { onMessage, onStatus: () => {} })
  await settle()
  expect(mocks.RealtimeClient).toHaveBeenCalledOnce()
  expect(mocks.client.channel.mock.calls).toEqual([['room:r1'], ['chat:secret']])

  const [, filter, onBroadcast] = mocks.channel.on.mock.calls[1] as unknown as [
    string,
    object,
    (message: { payload: unknown }) => void,
  ]
  expect(filter).toEqual({ event: 'chat' })
  onBroadcast({ payload: { n: 1 } })
  expect(onMessage).toHaveBeenCalledWith({ n: 1 })

  leaveRoom()
  await Promise.resolve()
  expect(mocks.client.removeChannel).toHaveBeenCalledOnce()
  expect(mocks.client.disconnect).not.toHaveBeenCalled()
  leaveChat()
  await vi.waitFor(() => expect(mocks.client.disconnect).toHaveBeenCalledOnce())

  // The next room starts on a connection of its own.
  channels.room('r2', { onVersion: () => {}, onStatus: () => {} })
  await settle()
  expect(mocks.RealtimeClient).toHaveBeenCalledTimes(2)
})
