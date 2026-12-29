import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiError } from './api.js'
import { CHAT_POLL_MS, CHAT_RETRY_MS, createLiveChat } from './liveChat.js'
import type { ChatHandlers } from './liveChat.js'
import type { Visibility } from './liveRoom.js'
import type { ChatMessage, ChatReply, SayReply } from './protocol.js'

const message = (n: number, by = 'owl'): ChatMessage => ({
  n,
  by,
  name: by,
  game: 0,
  line: 0,
  text: `said ${n}`,
})
const upTo = (n: number) => Array.from({ length: n }, (_, i) => message(i + 1))

function setup({ realtime = true, said = 3 } = {}) {
  const server = { said: upTo(said), topic: 'chat:mine' }
  const read = vi.fn(async (after: number): Promise<ChatReply> => ({
    topic: server.topic,
    you: 'fox',
    messages: server.said.filter((m) => m.n > after).slice(-100),
  }))
  const say = vi.fn(async (text: string): Promise<SayReply> => {
    const mine = { ...message(server.said.length + 1, 'fox'), text }
    server.said.push(mine)
    return { message: mine }
  })
  const channels: { topic: string; handlers: ChatHandlers; leave: ReturnType<typeof vi.fn> }[] = []
  const subscribe = vi.fn((topic: string, handlers: ChatHandlers) => {
    const leave = vi.fn()
    channels.push({ topic, handlers, leave })
    return leave
  })
  let hidden = false
  let onChange = () => {}
  const visibility: Visibility = {
    hidden: () => hidden,
    onChange(listener) {
      onChange = listener
      return () => {
        onChange = () => {}
      }
    },
  }
  const chat = createLiveChat({ read, say, subscribe: realtime ? subscribe : null, visibility })
  return {
    server,
    read,
    say,
    chat,
    channels,
    send(text: string) {
      chat.write(text)
      return chat.send()
    },
    numbers: () => chat.getState().messages.map((m) => m.n),
    // Someone else says something, and its broadcast arrives or gets lost.
    hear(arrives = true) {
      const next = message(server.said.length + 1)
      server.said.push(next)
      if (arrives) channels.at(-1)!.handlers.onMessage(next)
    },
    turn(away: boolean) {
      hidden = away
      onChange()
    },
    async open() {
      chat.start()
      await settle()
      channels.at(-1)?.handlers.onStatus('SUBSCRIBED')
      await settle()
      read.mockClear()
    },
  }
}

const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('live chat', () => {
  test('reads what was said, follows its own channel, and reads what it missed until then', async () => {
    const t = setup()
    t.chat.start()
    await settle()
    expect(t.read.mock.calls).toEqual([[0]])
    expect(t.numbers()).toEqual([1, 2, 3])
    expect(t.chat.getState().before).toBe(3)
    expect(t.channels.map((c) => c.topic)).toEqual(['chat:mine'])
    t.hear(false)
    t.channels[0].handlers.onStatus('SUBSCRIBED')
    await settle()
    expect(t.read.mock.calls).toEqual([[0], [3]])
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    expect(t.chat.getState().before).toBe(3)
  })

  test('takes messages from the channel without asking the server, for as long as it is up', async () => {
    const t = setup()
    await t.open()
    t.hear()
    t.hear()
    expect(t.numbers()).toEqual([1, 2, 3, 4, 5])
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(t.read).not.toHaveBeenCalled()
    expect(t.channels).toHaveLength(1)
  })

  test('asks for a message that got lost once the next one shows the gap', async () => {
    const t = setup()
    await t.open()
    t.hear(false)
    t.hear()
    expect(t.numbers()).toEqual([1, 2, 3, 5])
    await settle()
    expect(t.read.mock.calls).toEqual([[3]])
    expect(t.numbers()).toEqual([1, 2, 3, 4, 5])
    t.hear()
    await settle()
    expect(t.read).toHaveBeenCalledOnce()
  })

  test('shows your own message once, whether its answer or its broadcast comes first', async () => {
    const t = setup()
    await t.open()
    await t.send('hi')
    t.channels[0].handlers.onMessage(t.server.said.at(-1))
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    t.say.mockImplementationOnce(async () => {
      t.hear()
      return { message: t.server.said.at(-1)! }
    })
    await t.send('again')
    expect(t.numbers()).toEqual([1, 2, 3, 4, 5])
    expect(t.read).not.toHaveBeenCalled()
  })

  test('your message is on its way at once, and the same line once the server has it', async () => {
    const t = setup()
    await t.open()
    const sending = () => t.chat.getState().sending.map((s) => s.text)
    const first = t.send('gg')
    const second = t.send('gg')
    expect(sending()).toEqual(['gg', 'gg'])
    const ids = t.chat.getState().sending.map((s) => s.id)
    await Promise.all([first, second])
    expect(sending()).toEqual([])
    const mine = t.chat.getState().messages.filter((m) => m.text === 'gg')
    expect(mine.map((m) => m.sent)).toEqual(ids)
  })

  test('its broadcast can come before the answer, and it never shows twice', async () => {
    const t = setup()
    await t.open()
    t.say.mockImplementationOnce(async (text) => {
      const mine = { ...message(4, 'fox'), text }
      t.server.said.push(mine)
      t.channels[0].handlers.onMessage(mine)
      expect(t.chat.getState().sending).toEqual([])
      expect(t.chat.getState().messages.at(-1)).toMatchObject({ text: 'hi', sent: 1 })
      return { message: mine }
    })
    await t.send('hi')
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    expect(t.chat.getState().sending).toEqual([])
  })

  test('a message that comes back is not on its way any more', async () => {
    const t = setup()
    await t.open()
    t.say.mockRejectedValueOnce(new ApiError(429, 'too-fast', undefined, 800))
    await t.send('hi')
    expect(t.chat.getState()).toMatchObject({ draft: 'hi', sending: [], error: { wait: 800 } })
  })

  test('sends what is written, spaces tidied, and empties the field at once', async () => {
    const t = setup()
    await t.open()
    const sending = t.send('  nice   try ')
    expect(t.chat.getState().draft).toBe('')
    await sending
    expect(t.say.mock.calls).toEqual([['nice try']])
    await t.send('  ')
    expect(t.say).toHaveBeenCalledOnce()
  })

  test('a message the server refuses comes back with the reason, until it is sent again', async () => {
    const t = setup()
    await t.open()
    const error = new ApiError(429, 'too-fast')
    t.say.mockRejectedValueOnce(error)
    await t.send('hi')
    expect(t.chat.getState()).toMatchObject({ draft: 'hi', error })
    await t.chat.send()
    expect(t.chat.getState()).toMatchObject({ draft: '', error: null })
    expect(t.numbers()).toEqual([1, 2, 3, 4])
  })

  test('one that comes back goes before what is being written by then', async () => {
    const t = setup()
    await t.open()
    t.say.mockImplementationOnce(async () => {
      t.chat.write('something else')
      throw new ApiError(503, 'busy')
    })
    await t.send('hi')
    expect(t.chat.getState().draft).toBe('hi something else')
    expect(t.chat.getState().error).not.toBeNull()
    t.chat.dismiss()
    expect(t.chat.getState()).toMatchObject({ draft: 'hi something else', error: null })
  })

  test('of two sent and refused, neither is lost', async () => {
    const t = setup()
    await t.open()
    t.say.mockRejectedValue(new ApiError(429, 'too-fast'))
    await Promise.all([t.send('third'), t.send('fourth')])
    expect(t.chat.getState()).toMatchObject({ draft: 'third fourth', sending: [] })
  })

  test('what was said before you came is not taken for what you are sending', async () => {
    const t = setup()
    t.server.said.push({ ...message(4, 'fox'), text: 'gg' })
    let answer = () => {}
    t.say.mockImplementationOnce(
      () => new Promise((_, refuse) => (answer = () => refuse(new ApiError(503, 'busy')))),
    )
    t.chat.start()
    const sent = t.send('gg')
    await settle()
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    expect(t.chat.getState().sending).toHaveLength(1)
    answer()
    await sent
  })

  test('a message whose answer got lost is found in the room, and not offered again', async () => {
    const t = setup()
    await t.open()
    t.say.mockImplementationOnce(async (text) => {
      t.server.said.push({ ...message(4, 'fox'), text })
      throw new TypeError('offline')
    })
    t.read.mockRejectedValueOnce(new TypeError('offline'))
    await t.send('hi  there')
    // Still offline: as far as anyone can tell, it didn’t go.
    expect(t.chat.getState()).toMatchObject({ draft: 'hi there', error: expect.any(TypeError) })
    await vi.advanceTimersByTimeAsync(CHAT_RETRY_MS)
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    expect(t.chat.getState()).toMatchObject({ draft: '', error: null })
  })

  test('the same words sent twice, and the second lost, still come back', async () => {
    const t = setup()
    await t.open()
    const first = t.send('gg')
    t.say.mockRejectedValueOnce(new TypeError('offline'))
    await Promise.all([first, t.send('gg')])
    await settle()
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    expect(t.chat.getState()).toMatchObject({ draft: 'gg', error: expect.any(TypeError) })
  })

  test('a message that got lost on its way stays to be sent again', async () => {
    const t = setup()
    await t.open()
    t.server.said.push({ ...message(4), text: 'hi' })
    t.say.mockRejectedValueOnce(new TypeError('offline'))
    await t.send('hi')
    await settle()
    // Someone else said the same.
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    expect(t.chat.getState()).toMatchObject({ draft: 'hi', error: expect.any(TypeError) })
  })

  test('keeps the last 100', async () => {
    const t = setup({ said: 100 })
    await t.open()
    t.hear()
    expect(t.numbers()).toHaveLength(100)
    expect(t.numbers().at(0)).toBe(2)
  })

  test.each([true, false])('polls while no channel is up (Realtime %s)', async (realtime) => {
    const t = setup({ realtime })
    t.chat.start()
    await settle()
    t.channels[0]?.handlers.onStatus('CHANNEL_ERROR')
    t.hear(false)
    await vi.advanceTimersByTimeAsync(CHAT_POLL_MS)
    expect(t.numbers()).toEqual([1, 2, 3, 4])
    await vi.advanceTimersByTimeAsync(CHAT_POLL_MS)
    expect(t.read.mock.calls).toEqual([[0], [3], [4]])
  })

  test('a channel that breaks later is polled for until it is back', async () => {
    const t = setup()
    await t.open()
    t.channels[0].handlers.onStatus('TIMED_OUT')
    await vi.advanceTimersByTimeAsync(CHAT_POLL_MS)
    expect(t.read).toHaveBeenCalledOnce()
    t.channels[0].handlers.onStatus('SUBSCRIBED')
    await settle()
    expect(t.read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(10 * CHAT_POLL_MS)
    expect(t.read).toHaveBeenCalledTimes(2)
  })

  test('a hidden tab doesn’t poll, and one shown again asks at once', async () => {
    const t = setup({ realtime: false })
    await t.open()
    t.turn(true)
    await vi.advanceTimersByTimeAsync(10 * CHAT_POLL_MS)
    expect(t.read).not.toHaveBeenCalled()
    t.hear(false)
    t.turn(false)
    await settle()
    expect(t.numbers()).toEqual([1, 2, 3, 4])
  })

  test('tries again later when the server can’t say', async () => {
    const t = setup()
    t.read.mockRejectedValueOnce(new ApiError(503, 'busy'))
    t.chat.start()
    await vi.advanceTimersByTimeAsync(CHAT_RETRY_MS - 1)
    expect(t.read).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(t.numbers()).toEqual([1, 2, 3])
  })

  test('starts anew for each room, and nothing late from the last one gets in', async () => {
    const t = setup()
    await t.open()
    t.chat.write('half a th')
    let answer!: (reply: ChatReply) => void
    t.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    t.turn(false)
    t.chat.stop()
    expect(t.channels[0].leave).toHaveBeenCalledOnce()
    expect(t.chat.getState()).toEqual({
      messages: [],
      sending: [],
      before: 0,
      draft: '',
      error: null,
    })

    t.server.said = upTo(1)
    t.server.topic = 'chat:other'
    t.chat.start()
    answer({ topic: 'chat:mine', you: 'fox', messages: [message(9)] })
    t.channels[0].handlers.onMessage(message(10))
    await settle()
    expect(t.numbers()).toEqual([1])
    expect(t.channels.at(-1)!.topic).toBe('chat:other')
    expect(t.chat.getState().before).toBe(1)
  })

  test('ignores what isn’t a message', async () => {
    const t = setup()
    await t.open()
    for (const payload of [null, 'hi', {}, { n: 4 }, { n: '4', name: 'Owl', text: 'hi' }]) {
      t.channels[0].handlers.onMessage(payload)
    }
    expect(t.numbers()).toEqual([1, 2, 3])
  })
})
