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
  // The room joinOther opens for its first person and lets the next ones into.
  let code: string

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
    code = ''
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  async function joinOther(nickname: string): Promise<{ token: string; id: string }> {
    if (code !== '') return joinAs(db.sql, nickname, code)
    const made = await createAs(db.sql, nickname)
    code = made.code
    return made
  }

  const everythingIn = async (room: string) => ({
    room: await db.sql`select * from rooms where coalesce(code, id) = ${room}`,
    people: await db.sql`
      select people.* from people join rooms on rooms.id = room_id
      where coalesce(code, rooms.id) = ${room} order by people.id`,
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
    const main = await playIn((nickname) => joinAs(db.sql, nickname))
    const mainBefore = await everythingIn('main')
    const other = await playIn(joinOther)
    expect(await everythingIn('main')).toEqual(mainBefore)

    const otherBefore = await everythingIn(code)
    expect(otherBefore.people).toHaveLength(2)
    expect(await call(db.sql, 'leave', main.guest.token)).toMatchObject({ status: 200 })
    expect(await call(db.sql, 'leave', main.host.token)).toMatchObject({ status: 200 })
    expect(await everythingIn(code)).toEqual(otherBefore)
    expect(await call(db.sql, 'view', other.host.token)).toMatchObject({
      body: { room: { code, gameNumber: 1 }, you: { nickname: 'Ace' } },
    })
  })

  it('answers a token for its own room only, and no token for the main one', async () => {
    const mine = await joinAs(db.sql, 'Ace')
    const theirs = await joinOther('Ace')
    const roomOf = async (token: string | null) => {
      const { room, you } = (await call(db.sql, 'view', token)).body
      return { code: room.code, people: room.people.map((p: { id: string }) => p.id), you: you?.id }
    }
    expect(await roomOf(mine.token)).toEqual({ code: null, people: [mine.id], you: mine.id })
    expect(await roomOf(theirs.token)).toEqual({
      code,
      people: [theirs.id],
      you: theirs.id,
    })
    expect(await roomOf(null)).toEqual({ code: null, people: [mine.id], you: undefined })
  })

  it('hosts and seats each room on its own', async () => {
    for (let i = 0; i < 6; i++) await joinAs(db.sql, `p${i}`)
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
    await joinAs(db.sql, 'Ace')
    await joinAs(db.sql, 'Fox')
    const owl = await joinOther('Owl')
    await joinOther('Cat')
    const { id } = (await call(db.sql, 'view', owl.token)).body.room
    expect(sent).toEqual([
      ['room:main', 1],
      ['room:main', 2],
      [`room:${id}`, 2],
    ])
  })

  it('lets one room save while the other is locked', async () => {
    const theirs = await joinOther('Owl')
    let release!: () => void
    let locked!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    onTestFinished(() => release())
    const holding = new Promise<void>((resolve) => (locked = resolve))
    const holder = db.sql.begin(async (tx) => {
      await tx`select version from rooms where id = 'main' for update`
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
      await tx`select version from rooms where code = ${code} for update`
      locked()
      await gate
      await tx`delete from people where id = ${theirs.id}`
      await tx`update rooms set version = version + 1 where code = ${code}`
    })
    await holding
    // An action, since the other writes would miss their person later on and answer 401 anyway.
    const action = { type: 'arrange', order: ['c1'] }
    const queued = call(db.sql, 'action', theirs.token, { action })
    await waitForLockWait(db.admin, db.name)
    release()
    await holder
    expect(await queued).toEqual({ status: 401, body: { error: 'unknown-token' } })
    expect((await db.sql`select version from rooms where code = ${code}`)[0].version).toBe('2')
  })
})
