import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runLocked } from '../cycle.js'
import { ApiError } from '../errors.js'
import {
  call,
  createAs,
  createTestDatabase,
  DATABASE_URL,
  joinAs,
  waitForLockWait,
} from './harness.js'
import type { TestDatabase } from './harness.js'
import type { RoomView } from '../../src/live/protocol.js'

describe.skipIf(!DATABASE_URL)('server against Postgres', () => {
  let db: TestDatabase

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
  })

  const codeOf = async () => (await db.sql`select code from rooms`)[0].code as string
  // Joins like joinAs, but answers what the server said.
  const tryJoin = async (nickname: unknown) =>
    call(db.sql, 'join', null, { nickname, code: await codeOf() })

  const statusOf = async (id: string) =>
    (await db.sql`select status from people where id = ${id}`)[0]?.status as string | undefined
  const version = async () => Number((await db.sql`select version from rooms`)[0].version)
  const seatedCount = async () =>
    (await db.sql`select count(*)::int as n from people where status = 'seated'`)[0].n as number

  describe('join and view', () => {
    it('joins, returns a private token once, and shows the lobby', async () => {
      const owl = await createAs(db.sql, 'Owl')
      const joined = await tryJoin('  Ace ')
      expect(joined.status).toBe(200)
      expect(joined.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(joined.body).toMatchObject({ you: { status: 'seated' }, version: 2 })

      const [row] = await db.sql`select nickname, token_hash from people where nickname <> 'Owl'`
      expect(row.nickname).toBe('Ace')
      expect(row.token_hash).toHaveLength(32)
      expect(Buffer.from(row.token_hash).toString()).not.toContain(joined.body.token)

      const mine = await call(db.sql, 'view', joined.body.token)
      expect(mine.status).toBe(200)
      expect(mine.body).toMatchObject({
        version: 2,
        you: { id: joined.body.you.id, nickname: 'Ace', status: 'seated' },
        room: {
          hostId: owl.id,
          gameNumber: 0,
          seatNames: null,
          people: [
            { id: owl.id, nickname: 'Owl', isHost: true, away: false },
            { id: joined.body.you.id, nickname: 'Ace', isHost: false, away: false },
          ],
        },
        game: null,
      })
      expect(typeof mine.body.serverNow).toBe('number')
    })

    it('refuses taken and bad nicknames and unknown tokens', async () => {
      await joinAs(db.sql, 'Ace')
      expect(await tryJoin('ACE')).toEqual({
        status: 409,
        body: { error: 'nickname-taken' },
      })
      for (const nickname of ['', '   ', 'x'.repeat(17), 'a\u0000b', 42]) {
        expect(await tryJoin(nickname)).toEqual({
          status: 400,
          body: { error: 'bad-nickname' },
        })
      }
      const unknown = { status: 401, body: { error: 'unknown-token' } }
      expect(await call(db.sql, 'view', 'x'.repeat(43))).toEqual(unknown)
      expect(await call(db.sql, 'heartbeat')).toEqual(unknown)
      expect(await call(db.sql, 'tick')).toEqual(unknown)
      expect(await call(db.sql, 'start', 'nope')).toEqual(unknown)
      expect(await version()).toBe(1)
    })

    it('refuses the 51st person in the room', async () => {
      await createAs(db.sql, 'host')
      await db.sql`
        insert into people (room_id, nickname, token_hash, status)
        select rooms.id, 'p' || i, sha256(('t' || i)::bytea), 'watching'
        from rooms, generate_series(1, 49) i`
      expect(await tryJoin('late')).toEqual({
        status: 409,
        body: { error: 'room-full' },
      })
    })
  })

  describe('start', () => {
    it('lets the host start with 2 seated, and later joiners wait or watch', async () => {
      const host = await joinAs(db.sql, 'host')
      expect((await call(db.sql, 'start', host.token)).body).toEqual({
        error: 'not-enough-players',
      })
      const second = await joinAs(db.sql, 'second')

      expect(await call(db.sql, 'start', second.token)).toEqual({
        status: 403,
        body: { error: 'not-host' },
      })
      const before = await version()
      const started = await call(db.sql, 'start', host.token)
      expect(started).toEqual({ status: 200, body: { version: before + 1 } })
      expect(await call(db.sql, 'start', host.token)).toEqual({
        status: 409,
        body: { error: 'game-running' },
      })

      const view = await call(db.sql, 'view', second.token)
      expect(view.body.room.gameNumber).toBe(1)
      expect(Object.values(view.body.room.seatNames).sort()).toEqual(['host', 'second'])
      expect(view.body.game.you).toBe(second.id)
      expect(view.body.game.seats.map((s: { id: string }) => s.id)).toEqual(
        view.body.room.people.slice(0, 2).map((p: { id: string }) => p.id),
      )
      const [room] = await db.sql`select game from rooms`
      expect(room.game.seats.map((s: { id: string }) => s.id)).toHaveLength(2)

      const statuses = []
      for (let i = 0; i < 6; i++) {
        statuses.push((await tryJoin(`late${i}`)).body.you.status)
      }
      expect(statuses).toEqual(['waiting', 'waiting', 'waiting', 'waiting', 'watching', 'watching'])

      const late = await call(db.sql, 'view', (await joinAs(db.sql, 'watcher')).token)
      expect(late.body.game).toMatchObject({ you: null, hand: null })
    })
  })

  describe('leave', () => {
    it('deletes the row and promotes the next in join order with no game running', async () => {
      const people = []
      for (let i = 0; i < 6; i++) people.push(await joinAs(db.sql, `p${i}`))
      const watcher = await joinAs(db.sql, 'watcher')
      const queued = await joinAs(db.sql, 'queued')
      expect(await statusOf(watcher.id)).toBe('watching')

      expect((await call(db.sql, 'leave', people[3].token)).status).toBe(200)
      expect(await statusOf(people[3].id)).toBeUndefined()
      expect(await statusOf(watcher.id)).toBe('seated')
      expect(await statusOf(queued.id)).toBe('watching')
      const view = await call(db.sql, 'view', watcher.token)
      expect(view.body.room.hostId).toBe(people[0].id)
      expect(await call(db.sql, 'view', people[3].token)).toMatchObject({ status: 401 })
    })

    it('hands a seat in a running game to a bot and keeps the nickname reserved', async () => {
      const host = await joinAs(db.sql, 'host')
      const leaver = await joinAs(db.sql, 'leaver')
      await joinAs(db.sql, 'third')
      await call(db.sql, 'start', host.token)

      expect((await call(db.sql, 'leave', leaver.token)).status).toBe(200)
      const [row] =
        await db.sql`select status, token_hash, seat_order from people where id = ${leaver.id}`
      expect(row).toEqual({ status: 'left', token_hash: null, seat_order: null })
      const view = await call(db.sql, 'view', host.token)
      expect(view.body.room.people.find((p: { id: string }) => p.id === leaver.id)).toMatchObject({
        status: 'left',
        away: true,
      })
      expect(view.body.game.seats.find((s: { id: string }) => s.id === leaver.id).away).toBe(true)
      expect(await call(db.sql, 'heartbeat', leaver.token)).toMatchObject({ status: 401 })
      expect((await tryJoin('leaver')).body).toEqual({
        error: 'nickname-taken',
      })
    })
  })

  describe('presence', () => {
    it('deletes people gone for 10 minutes and moves the host after 20 seconds', async () => {
      const host = await joinAs(db.sql, 'host')
      const second = await joinAs(db.sql, 'second')
      await joinAs(db.sql, 'third')
      for (let i = 0; i < 5; i++) await joinAs(db.sql, `p${i}`)
      const gone = await joinAs(db.sql, 'gone')
      expect(await statusOf(gone.id)).toBe('watching')

      await db.sql`update people set last_seen = statement_timestamp() - interval '11 minutes' where id = ${gone.id}`
      await db.sql`update people set last_seen = statement_timestamp() - interval '30 seconds' where id = ${host.id}`
      const before = await version()
      const view = await call(db.sql, 'view', second.token)
      expect(await statusOf(gone.id)).toBeUndefined()
      expect(view.body.version).toBe(before + 1)
      expect(view.body.room.hostId).toBe(second.id)
      expect(view.body.room.people[0]).toMatchObject({ id: host.id, away: true, isHost: false })

      expect(await call(db.sql, 'start', second.token)).toMatchObject({ status: 200 })
    })

    it('lets a host who comes back start, since the caller never counts as stale', async () => {
      const host = await joinAs(db.sql, 'host')
      await joinAs(db.sql, 'second')
      await joinAs(db.sql, 'third')
      await db.sql`update people set last_seen = statement_timestamp() - interval '30 seconds' where id = ${host.id}`
      expect(await call(db.sql, 'start', host.token)).toMatchObject({ status: 200 })
    })

    it('deletes stale seats with no game running and promotes', async () => {
      const people = []
      for (let i = 0; i < 6; i++) people.push(await joinAs(db.sql, `p${i}`))
      const watcher = await joinAs(db.sql, 'watcher')
      await db.sql`update people set last_seen = statement_timestamp() - interval '11 minutes' where id = ${people[0].id}`
      await call(db.sql, 'heartbeat', watcher.token)
      expect(await statusOf(people[0].id)).toBeUndefined()
      expect(await statusOf(watcher.id)).toBe('seated')
    })

    it('shows a sleeping player away in a running game, without a bot, and back when they return', async () => {
      const host = await joinAs(db.sql, 'host')
      const sleeper = await joinAs(db.sql, 'sleeper')
      await joinAs(db.sql, 'third')
      await call(db.sql, 'start', host.token)
      await db.sql`update people set last_seen = statement_timestamp() - interval '30 seconds' where id = ${sleeper.id}`
      const awayOf = (body: RoomView) => ({
        person: body.room.people.find((p) => p.id === sleeper.id)!.away,
        seat: body.game!.seats.find((s) => s.id === sleeper.id)!.away,
      })

      const seen = await call(db.sql, 'view', host.token)
      expect(awayOf(seen.body)).toEqual({ person: true, seat: false })
      expect(await statusOf(sleeper.id)).toBe('seated')

      const back = await call(db.sql, 'heartbeat', sleeper.token)
      expect(back.body.version).toBe(seen.body.version)
      const again = await call(db.sql, 'view', host.token)
      expect(awayOf(again.body)).toEqual({ person: false, seat: false })
    })

    it('updates last_seen on a heartbeat without bumping the version', async () => {
      const me = await joinAs(db.sql, 'me')
      await db.sql`update people set last_seen = statement_timestamp() - interval '10 seconds'`
      const before = await version()
      expect(await call(db.sql, 'heartbeat', me.token)).toEqual({
        status: 200,
        body: { version: before },
      })
      const [row] = await db.sql`
        select last_seen > statement_timestamp() - interval '5 seconds' as fresh from people`
      expect(row.fresh).toBe(true)
      expect(await version()).toBe(before)
    })
  })

  describe('concurrency', () => {
    it('seats exactly 6 when joins race at 5 seated', async () => {
      for (let i = 0; i < 5; i++) await joinAs(db.sql, `p${i}`)
      const replies = await Promise.all(Array.from({ length: 6 }, (_, i) => tryJoin(`race${i}`)))
      expect(replies.every((r) => r.status === 200)).toBe(true)
      expect(replies.filter((r) => r.body.you.status === 'seated')).toHaveLength(1)
      expect(replies.filter((r) => r.body.you.status === 'watching')).toHaveLength(5)
      expect(new Set(replies.map((r) => r.body.version)).size).toBe(6)
      expect(await seatedCount()).toBe(6)
      expect(await version()).toBe(11)
    })

    it('starts one game when two starts race', async () => {
      const host = await joinAs(db.sql, 'host')
      await joinAs(db.sql, 'second')
      await joinAs(db.sql, 'third')
      const replies = await Promise.all([
        call(db.sql, 'start', host.token),
        call(db.sql, 'start', host.token),
      ])
      expect(replies.map((r) => r.status).sort()).toEqual([200, 409])
      expect(replies.find((r) => r.status === 409)!.body).toEqual({ error: 'game-running' })
      const [room] = await db.sql`select game_number, version from rooms`
      expect(room.game_number).toBe(1)
      expect(Number(room.version)).toBe(4)
    })

    it('puts a finished game away once when two presses race, and everyone stays seated', async () => {
      const host = await joinAs(db.sql, 'host')
      const second = await joinAs(db.sql, 'second')
      await call(db.sql, 'start', host.token)
      expect((await call(db.sql, 'host', host.token, { lobby: true })).body).toEqual({
        error: 'game-running',
      })
      const over = { kind: 'over', winners: [host.id], tie: false }
      await db.sql`update rooms set game = jsonb_set(game, '{phase}', ${db.sql.json(over)})`
      expect((await call(db.sql, 'host', second.token, { lobby: true })).body).toEqual({
        error: 'not-host',
      })
      const before = await version()

      const replies = await Promise.all([
        call(db.sql, 'host', host.token, { lobby: true }),
        call(db.sql, 'host', host.token, { lobby: true }),
      ])
      expect(replies.map((r) => r.status)).toEqual([200, 200])
      expect(await version()).toBe(before + 1)
      expect(await seatedCount()).toBe(2)
      const seen = (await call(db.sql, 'view', second.token)).body
      expect(seen.game).toBeNull()
      expect(seen.room.people.map((p: { id: string }) => p.id)).toEqual([host.id, second.id])
      expect((await call(db.sql, 'start', host.token)).status).toBe(200)
    })

    it('makes a writer queued on the room lock save on top of the save it waited for', async () => {
      await joinAs(db.sql, 'first')
      const start = await version()
      let release!: () => void
      let locked!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      const holding = new Promise<void>((resolve) => (locked = resolve))

      const other = db.sql.begin(async (tx) => {
        await tx`select version from rooms for update`
        locked()
        await gate
        await tx`
          insert into people (room_id, nickname, token_hash, status)
          select id, 'other', sha256('other'::bytea), 'watching' from rooms`
        await tx`update rooms set version = version + 1`
      })
      await holding
      const queued = tryJoin('queued')
      await waitForLockWait(db.admin, db.name)
      release()
      await other

      const reply = await queued
      expect(reply.status).toBe(200)
      expect(reply.body.version).toBe(start + 2)
      expect(await version()).toBe(start + 2)
      const names = await db.sql`select nickname from people order by nickname`
      expect(names.map((r) => r.nickname)).toEqual(['first', 'other', 'queued'])
    })

    it('finishes a read-path last_seen update that waits on a locked transaction', async () => {
      const me = await joinAs(db.sql, 'me')
      await db.sql`update people set last_seen = statement_timestamp() - interval '10 seconds'`
      let release!: () => void
      let locked!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      const holding = new Promise<void>((resolve) => (locked = resolve))

      const writer = db.sql.begin(async (tx) => {
        await tx`select version from rooms for update`
        await tx`update people set nickname = nickname where id = ${me.id}`
        locked()
        await gate
      })
      await holding
      const beat = call(db.sql, 'heartbeat', me.token)
      await waitForLockWait(db.admin, db.name)
      release()
      await writer
      expect(await beat).toMatchObject({ status: 200 })
      const [row] = await db.sql`
        select last_seen > statement_timestamp() - interval '5 seconds' as fresh from people`
      expect(row.fresh).toBe(true)
    })

    it('reruns on a serialization failure and gives up with busy', async () => {
      await createAs(db.sql, 'host')
      const auth = { kind: 'joiner', code: await codeOf() } as const
      let attempts = 0
      const result = await runLocked(db.sql, auth, () => {
        attempts++
        if (attempts === 1) throw Object.assign(new Error('conflict'), { code: '40001' })
        return 'done'
      })
      expect(result.value).toBe('done')
      expect(attempts).toBe(2)

      attempts = 0
      const busy = await runLocked(db.sql, auth, () => {
        attempts++
        throw Object.assign(new Error('deadlock'), { code: '40P01' })
      }).catch((error: unknown) => error)
      expect(busy).toBeInstanceOf(ApiError)
      expect(busy).toMatchObject({ status: 503, code: 'busy' })
      expect(attempts).toBe(4)
    })
  })
})
