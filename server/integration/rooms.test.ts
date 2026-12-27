import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import {
  call,
  createAs,
  createTestDatabase,
  DATABASE_URL,
  joinAs,
  waitForLockWait,
} from './harness.js'
import type { TestDatabase } from './harness.js'

describe.skipIf(!DATABASE_URL)('several rooms against Postgres', () => {
  let db: TestDatabase
  // The rooms joinOne and joinOther open for their first person and let the next ones into.
  let one: string
  let other: string

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
    one = ''
    other = ''
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  async function joinOne(nickname: string): Promise<{ token: string; id: string }> {
    if (one !== '') return joinAs(db.sql, nickname, one)
    const made = await createAs(db.sql, nickname)
    one = made.code
    return made
  }

  async function joinOther(nickname: string): Promise<{ token: string; id: string }> {
    if (other !== '') return joinAs(db.sql, nickname, other)
    const made = await createAs(db.sql, nickname)
    other = made.code
    return made
  }

  const everythingIn = async (code: string) => ({
    room: await db.sql`select * from rooms where code = ${code}`,
    people: await db.sql`
      select people.* from people join rooms on rooms.id = room_id
      where code = ${code} order by people.id`,
  })

  async function playIn(join: (nickname: string) => Promise<{ token: string; id: string }>) {
    const host = await join('Ace')
    const guest = await join('Fox')
    const passing = await join('Owl')
    expect(await call(db.sql, 'leave', passing.token)).toMatchObject({ status: 200 })
    expect(await call(db.sql, 'start', host.token)).toMatchObject({ status: 200 })
    const { game } = (await call(db.sql, 'view', host.token)).body
    const turn = game.turn.seat === host.id ? host : guest
    const hand = (await call(db.sql, 'view', turn.token)).body.game.hand
    const order = hand.map((card: { id: string }) => card.id).reverse()
    const arranged = await call(db.sql, 'action', turn.token, {
      action: { type: 'arrange', order },
    })
    expect(arranged.status).toBe(200)
    await db.sql`
      update rooms set game = jsonb_set(game, '{phase,deadline}', '1')
      where id = (select room_id from people where id = ${host.id})`
    const ticked = await call(db.sql, 'tick', guest.token)
    expect(ticked.body.version).toBeGreaterThan(arranged.body.version)
    await db.sql`
      update people set last_seen = statement_timestamp() - interval '10 seconds'
      where id = ${guest.id}`
    expect(await call(db.sql, 'heartbeat', guest.token)).toMatchObject({ status: 200 })
    return { host, guest }
  }

  it('plays a game in one room without touching the other', async () => {
    const first = await playIn(joinOne)
    const firstBefore = await everythingIn(one)
    const second = await playIn(joinOther)
    expect(await everythingIn(one)).toEqual(firstBefore)

    const secondBefore = await everythingIn(other)
    expect(secondBefore.people).toHaveLength(2)
    expect(await call(db.sql, 'leave', first.guest.token)).toMatchObject({ status: 200 })
    expect(await call(db.sql, 'leave', first.host.token)).toMatchObject({ status: 200 })
    expect(await everythingIn(other)).toEqual(secondBefore)
    expect(await call(db.sql, 'view', second.host.token)).toMatchObject({
      body: { room: { code: other, gameNumber: 1 }, you: { nickname: 'Ace' } },
    })
  })

  it('answers a token for its own room only', async () => {
    const mine = await joinOne('Ace')
    const theirs = await joinOther('Ace')
    const roomOf = async (token: string) => {
      const { room, you } = (await call(db.sql, 'view', token)).body
      return { code: room.code, people: room.people.map((p: { id: string }) => p.id), you: you.id }
    }
    expect(await roomOf(mine.token)).toEqual({ code: one, people: [mine.id], you: mine.id })
    expect(await roomOf(theirs.token)).toEqual({ code: other, people: [theirs.id], you: theirs.id })
  })

  it('hosts and seats each room on its own', async () => {
    for (let i = 0; i < 6; i++) await joinOne(`p${i}`)
    const theirs = await joinOther('p0')
    const view = (await call(db.sql, 'view', theirs.token)).body
    expect(view).toMatchObject({ room: { hostId: theirs.id }, you: { status: 'seated' } })
  })

  it('sends each version to the channel of its own room', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_test')
    const sent: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const [{ topic, payload }] = JSON.parse(init.body as string).messages
        sent.push([topic, payload.version])
        return new Response(null, { status: 202 })
      }),
    )
    const ace = await joinOne('Ace')
    await joinOne('Fox')
    const owl = await joinOther('Owl')
    await joinOther('Cat')
    const topicOf = async (person: { token: string }) =>
      `room:${(await call(db.sql, 'view', person.token)).body.room.id}`
    // Nobody follows a room before its maker has the answer.
    expect(sent).toEqual([
      [await topicOf(ace), 2],
      [await topicOf(owl), 2],
    ])
  })

  it('lets one room save while the other is locked', async () => {
    await joinOne('Ace')
    const theirs = await joinOther('Owl')
    let release!: () => void
    let locked!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    onTestFinished(() => release())
    const holding = new Promise<void>((resolve) => (locked = resolve))
    const holder = db.sql.begin(async (tx) => {
      await tx`select version from rooms where code = ${one} for update`
      locked()
      await gate
    })
    await holding
    expect(await call(db.sql, 'leave', theirs.token)).toMatchObject({ status: 200 })
    release()
    await holder
  })

  it('refuses a token whose person went while the request waited for the room', async () => {
    const theirs = await joinOther('Owl')
    let release!: () => void
    let locked!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    onTestFinished(() => release())
    const holding = new Promise<void>((resolve) => (locked = resolve))
    const holder = db.sql.begin(async (tx) => {
      await tx`select version from rooms where code = ${other} for update`
      locked()
      await gate
      await tx`delete from people where id = ${theirs.id}`
      await tx`update rooms set version = version + 1 where code = ${other}`
    })
    await holding
    // An action, since the other writes would miss their person later on and answer 401 anyway.
    const action = { type: 'arrange', order: ['c1'] }
    const queued = call(db.sql, 'action', theirs.token, { action })
    await waitForLockWait(db.admin, db.name)
    release()
    await holder
    expect(await queued).toEqual({ status: 401, body: { error: 'unknown-token' } })
    expect((await db.sql`select version from rooms where code = ${other}`)[0].version).toBe('2')
  })
})
