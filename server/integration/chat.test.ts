import type { TransactionSql } from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage, ChatReply } from '../../src/live/protocol.js'
import { chatTopic } from '../chat.js'
import { clock } from '../cycle.js'
import { hashToken } from '../token.js'
import { call, createAs, createTestDatabase, DATABASE_URL, joinAs } from './harness.js'
import type { TestDatabase } from './harness.js'

const tooFast = (wait: number) => ({ status: 429, body: { error: 'too-fast', wait } })
// Said before the room's first game.
const LOBBY = { game: 0, line: 0 }
const UNKNOWN = { status: 401, body: { error: 'unknown-token' } }

describe.skipIf(!DATABASE_URL)('chat', () => {
  let db: TestDatabase
  const realNow = clock.now
  let now = 0

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    now = realNow()
    clock.now = () => now
    await db.reset()
  })
  afterEach(() => {
    clock.now = realNow
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  type Who = { token: string }
  const say = (who: Who, text: unknown) => call(db.sql, 'say', who.token, { text })
  const read = async (who: Who, after?: number) =>
    (await call(db.sql, 'chat', who.token, after === undefined ? {} : { after: String(after) }))
      .body as ChatReply
  const texts = async (who: Who) => (await read(who)).messages.map((m) => m.text)
  const versions = async () =>
    (await db.sql`select version from rooms order by id`).map((row) => Number(row.version))
  // Runs work while a transaction that has done `held` is still open.
  const during = (held: (tx: TransactionSql) => Promise<unknown>, work: () => Promise<void>) =>
    db.sql.begin(async (tx) => {
      await held(tx)
      await work()
    })

  it('shows everyone in the room what was said, in order, with who said it', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    const owl = await joinAs(db.sql, 'Owl')
    expect(await say(fox, ' hello  there ')).toEqual({
      status: 200,
      body: { message: { n: 1, by: fox.id, name: 'Fox', ...LOBBY, text: 'hello there' } },
    })
    await say(owl, 'hi')
    const messages: ChatMessage[] = [
      { n: 1, by: fox.id, name: 'Fox', ...LOBBY, text: 'hello there' },
      { n: 2, by: owl.id, name: 'Owl', ...LOBBY, text: 'hi' },
    ]
    expect((await read(fox)).messages).toEqual(messages)
    expect((await read(owl)).messages).toEqual(messages)
    expect((await read(owl, 1)).messages).toEqual(messages.slice(1))
    expect((await read(owl, 2)).messages).toEqual([])
    // Someone who joins later reads it too.
    expect((await read(await joinAs(db.sql, 'Cat'))).messages).toEqual(messages)
  })

  it('takes the name from the token, whatever the browser sends with it', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    const owl = await joinAs(db.sql, 'Owl')
    const forged = { text: 'I give up', name: 'Owl', by: owl.id, n: 99, watching: true }
    const { body } = await call(db.sql, 'say', fox.token, forged)
    expect(body.message).toEqual({ n: 1, by: fox.id, name: 'Fox', ...LOBBY, text: 'I give up' })
  })

  it('notes how far the game had come, so its lines and the chat keep their order', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    await joinAs(db.sql, 'Owl')
    await call(db.sql, 'start', fox.token)
    const place = async (text: string) => (await say(fox, text)).body.message
    const { log } = (await call(db.sql, 'view', fox.token)).body.game
    expect(log.length).toBeGreaterThan(0)
    expect(await place('go')).toMatchObject({ game: 1, line: log.length })
    // A long game keeps only its last entries.
    await db.sql`update rooms set game = game || '{"logStart": 40}'`
    expect(await place('still going')).toMatchObject({ game: 1, line: 40 + log.length })
    expect((await read(fox)).messages.map((m) => m.line)).toEqual([log.length, 40 + log.length])
  })

  it('marks people without a seat', async () => {
    const people = []
    for (const name of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) people.push(await joinAs(db.sql, name))
    expect((await say(people[6], 'any seat?')).body.message).toMatchObject({ watching: true })
    expect((await say(people[5], 'no')).body.message).not.toHaveProperty('watching')
  })

  it('stays inside its room, for people with a token of that room', async () => {
    const fox = await createAs(db.sql, 'Fox')
    const owl = await createAs(db.sql, 'Owl')
    await say(fox, 'only mine')
    expect(await texts(owl)).toEqual([])
    for (const token of [null, 'made-up']) {
      expect(await call(db.sql, 'chat', token)).toEqual(UNKNOWN)
      expect(await call(db.sql, 'say', token, { text: 'hi' })).toEqual(UNKNOWN)
    }
    const cat = await joinAs(db.sql, 'Cat', fox.code)
    await call(db.sql, 'leave', cat.token)
    expect(await call(db.sql, 'chat', cat.token)).toEqual(UNKNOWN)
    const dog = await joinAs(db.sql, 'Dog', fox.code)
    await call(db.sql, 'host', fox.token, { remove: dog.id })
    expect(await call(db.sql, 'chat', dog.token)).toMatchObject({ status: 403 })
    expect(await say(dog, 'let me in')).toMatchObject({ status: 403 })
    expect(await texts(fox)).toEqual(['only mine'])
  })

  it('refuses what isn’t a message', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    for (const text of [undefined, '', '  ', 5, 'x'.repeat(201)]) {
      expect(await say(fox, text)).toEqual({ status: 400, body: { error: 'bad-message' } })
    }
    for (const after of ['-1', 'x', '1.5']) {
      expect((await call(db.sql, 'chat', fox.token, { after })).status).toBe(400)
    }
    expect(await texts(fox)).toEqual([])
  })

  it('takes two messages a second and ten in ten seconds from one person', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    const owl = await joinAs(db.sql, 'Owl')
    for (let i = 1; i <= 10; i += 2) {
      expect((await say(fox, `${i}`)).status).toBe(200)
      expect((await say(fox, `${i + 1}`)).status).toBe(200)
      // The first two of ten were said ten seconds before they stop counting.
      expect(await say(fox, 'too much')).toEqual(tooFast(i < 9 ? 1000 : 6000))
      now += 1000
    }
    expect(await say(fox, 'too much')).toEqual(tooFast(5000))
    expect((await say(owl, 'my turn')).status).toBe(200)
    // The first two were said ten seconds ago now.
    now += 4999
    expect(await say(fox, 'too much')).toEqual(tooFast(1))
    now += 1
    expect((await say(fox, '11')).status).toBe(200)
    expect(await texts(fox)).toEqual(
      [...Array(10).keys()].map((i) => `${i + 1}`).concat('my turn', '11'),
    )
  })

  it('counts messages sent at the same moment one after the other', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    const replies = await Promise.all([...Array(8).keys()].map((i) => say(fox, `${i}`)))
    expect(replies.filter((r) => r.status === 200)).toHaveLength(2)
    expect((await read(fox)).messages.map((m) => m.n)).toEqual([1, 2])
  })

  it('keeps the last 100 messages, across games', async () => {
    const { token, id } = await joinAs(db.sql, 'Fox')
    const owl = await joinAs(db.sql, 'Owl')
    await db.sql`
      insert into chat_messages
        (room_id, n, person_id, nickname, watching, game_number, log_line, body, said_at)
      select r.id, i, ${id}, 'Fox', false, 0, 0, 'line ' || i, now() - interval '1 minute'
      from rooms r, generate_series(1, 100) i`
    expect((await call(db.sql, 'start', token)).status).toBe(200)
    await say(owl, 'line 101')
    const { messages } = await read({ token })
    expect(messages).toHaveLength(100)
    expect([messages[0].text, messages.at(-1)!.text]).toEqual(['line 2', 'line 101'])
    expect(await db.sql`select n from chat_messages`).toHaveLength(100)
  })

  it('goes with the room, and only that room’s', async () => {
    const fox = await createAs(db.sql, 'Fox')
    const owl = await createAs(db.sql, 'Owl')
    await say(fox, 'bye')
    await say(owl, 'still here')
    await call(db.sql, 'leave', fox.token)
    expect(await db.sql`select body from chat_messages`).toEqual([{ body: 'still here' }])
  })

  it('is no move in the game, and neither holds up the other', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    const owl = await joinAs(db.sql, 'Owl')
    const before = await versions()
    await say(fox, 'go')
    expect(await versions()).toEqual(before)
    const [{ id }] = await db.sql`select id from rooms`
    // Someone's move has the room.
    await during(
      (tx) => tx`select 1 from rooms where id = ${id} for update`,
      async () => expect((await say(owl, 'your move')).status).toBe(200),
    )
    // Someone's message is on its way, and the game starts all the same.
    await during(
      (tx) => tx`
        insert into chat_messages
          (room_id, n, person_id, nickname, watching, game_number, log_line, body)
        values (${id}, 50, ${fox.id}, 'Fox', false, 0, 0, 'slow')`,
      async () => expect((await call(db.sql, 'start', fox.token)).status).toBe(200),
    )
  })

  it('goes to each person’s own channel, whose name only they are told', async () => {
    const fox = await joinAs(db.sql, 'Fox')
    const owl = await joinAs(db.sql, 'Owl')
    await call(db.sql, 'kitty', fox.token, { add: true })
    const gone = await joinAs(db.sql, 'Gone')
    await call(db.sql, 'leave', gone.token)
    const topics = [fox, owl].map((who) => chatTopic(hashToken(who.token)))
    expect(await read(fox)).toMatchObject({ topic: topics[0], you: fox.id })
    const view = JSON.stringify((await call(db.sql, 'view', owl.token)).body)
    expect(view).not.toContain('chat:')

    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test')
    const post = vi.fn<typeof fetch>(async () => new Response(null, { status: 202 }))
    vi.stubGlobal('fetch', post)
    const { message } = (await say(fox, 'psst')).body
    expect(post).toHaveBeenCalledOnce()
    const sent = JSON.parse(post.mock.calls[0][1]!.body as string).messages
    expect(sent).toEqual(
      topics.map((topic) => ({ topic, event: 'chat', payload: message, private: false })),
    )
  })
})

// The code of the release with chat and its table reach the live game separately, in either order.
describe.skipIf(!DATABASE_URL)('chat before its table is there', () => {
  it('is empty and says to try again, and the game goes on', async () => {
    const db = await createTestDatabase('20261229120000_chat.sql')
    try {
      const fox = await joinAs(db.sql, 'Fox')
      await joinAs(db.sql, 'Owl')
      const reply = await call(db.sql, 'chat', fox.token)
      expect(reply).toMatchObject({ status: 200, body: { messages: [] } })
      expect(await call(db.sql, 'say', fox.token, { text: 'hi' })).toEqual({
        status: 503,
        body: { error: 'busy' },
      })
      expect((await call(db.sql, 'start', fox.token)).status).toBe(200)
      expect((await call(db.sql, 'view', fox.token)).status).toBe(200)
      expect((await call(db.sql, 'leave', fox.token)).status).toBe(200)
    } finally {
      await db.drop()
    }
  }, 30_000)
})
