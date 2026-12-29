import type { TransactionSql } from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { CREATE_LOCK, createRoom } from '../rooms.js'
import { hashToken, newToken } from '../token.js'
import {
  call,
  createAs,
  createTestDatabase,
  DATABASE_URL,
  joinAs,
  waitForLockWait,
} from './harness.js'
import type { TestDatabase } from './harness.js'
import type { RoomsReply, RoomView } from '../../src/live/protocol.js'

const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'

describe.skipIf(!DATABASE_URL)('creating, listing and closing rooms', () => {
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

  const viewOf = async (token: string) => (await call(db.sql, 'view', token)).body as RoomView
  const list = async () => (await call(db.sql, 'rooms')).body as RoomsReply
  const names = async () => (await list()).rooms.map((r) => r.name)
  const roomExists = async (code: string) =>
    (await db.sql`select 1 from rooms where code = ${code}`).length === 1
  // By default for longer than a lobby waits.
  const quiet = (code: string, ago = '601 seconds') =>
    db.sql`
      update people set last_seen = statement_timestamp() - ${ago}::interval
      where room_id = (select id from rooms where code = ${code})`
  const leave = async (person: { token: string }) =>
    expect((await call(db.sql, 'leave', person.token)).status).toBe(200)
  // A room with one seated person, without going through create.
  async function insertRoom(tx: TransactionSql, id: string, code: string) {
    await tx`insert into rooms (id, code, name) values (${id}, ${code}, ${id})`
    await tx`
      insert into people (room_id, nickname, token_hash, status, seat_order)
      values (${id}, 'someone', sha256(${id}::bytea), 'seated', nextval('people_seat_order_seq'))`
  }
  const fill = (count: number) =>
    db.sql.begin(async (tx) => {
      for (let i = 0; i < count; i++) await insertRoom(tx, `full-${i}`, `BBBB${LETTERS[i]}`)
    })
  // Does its work in a transaction that stays open until commit is called.
  async function hold(work: (tx: TransactionSql) => Promise<void>) {
    let release!: () => void
    let ready!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const done = new Promise<void>((resolve) => (ready = resolve))
    onTestFinished(() => release())
    const held = db.sql.begin(async (tx) => {
      await work(tx)
      ready()
      await gate
    })
    await Promise.race([done, held])
    return {
      async commit() {
        release()
        await held
      },
    }
  }

  describe('create', () => {
    it('seats its maker as host in a public room with their name and a code', async () => {
      const reply = await call(db.sql, 'create', null, { nickname: ' Fox ' })
      expect(reply).toMatchObject({ status: 200, body: { you: { status: 'seated' }, version: 1 } })
      const view = await viewOf(reply.body.token)
      expect(view).toMatchObject({
        version: 1,
        room: { name: 'Fox’s room', isPublic: true, hostId: reply.body.you.id, gameNumber: 0 },
        you: { id: reply.body.you.id, nickname: 'Fox', status: 'seated' },
        game: null,
      })
      expect(view.room.code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{5}$/)
    })

    it('refuses a bad nickname and makes no room', async () => {
      expect(await call(db.sql, 'create', null, { nickname: ' ' })).toEqual({
        status: 400,
        body: { error: 'bad-nickname' },
      })
      expect(await db.sql`select 1 from rooms`).toHaveLength(0)
    })

    it('numbers a second room of the same name, and gives the number back', async () => {
      const first = await createAs(db.sql, 'Fox')
      const second = await createAs(db.sql, 'fox')
      expect((await viewOf(second.token)).room.name).toBe('fox’s room 2')
      await leave(first)
      expect((await viewOf((await createAs(db.sql, 'Fox')).token)).room.name).toBe('Fox’s room')
    })

    it('draws another code when a room has the first one', async () => {
      const creator = () => ({
        id: crypto.randomUUID(),
        nickname: 'Fox',
        tokenHash: hashToken(newToken()),
      })
      const drawn = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1]
      const pick = () => drawn.shift()!
      await createRoom(db.sql, creator(), true, pick)
      await createRoom(db.sql, creator(), true, pick)
      const codes = await db.sql`select code from rooms order by code`
      expect(codes.map((r) => r.code)).toEqual(['BBBBB', 'CCCCC'])
    })

    it('refuses a 21st room asked for while the 20th is being made', async () => {
      await fill(19)
      expect((await list()).full).toBe(false)
      const twentieth = await hold(async (tx) => {
        await tx`select pg_advisory_xact_lock(${CREATE_LOCK})`
        await insertRoom(tx, 'full-19', 'CCCCC')
      })
      const late = call(db.sql, 'create', null, { nickname: 'Owl' })
      await waitForLockWait(db.admin, db.name)
      await twentieth.commit()
      expect(await late).toEqual({ status: 409, body: { error: 'too-many-rooms' } })
      expect(await db.sql`select 1 from rooms`).toHaveLength(20)
      expect((await list()).full).toBe(true)
    })

    it('keeps a room somebody gets into while it waits to delete it', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = newToken()
      const joining = await hold(async (tx) => {
        const [room] = await tx`
          update rooms set version = version + 1 where code = ${fox.code} returning id`
        await tx`
          insert into people (room_id, nickname, token_hash, status, seat_order)
          values (${room.id}, 'Owl', ${hashToken(owl)}, 'seated', nextval('people_seat_order_seq'))`
      })
      await quiet(fox.code)
      const creating = call(db.sql, 'create', null, { nickname: 'Cat' })
      await waitForLockWait(db.admin, db.name)
      await joining.commit()
      expect((await creating).status).toBe(200)
      expect((await viewOf(owl)).room.code).toBe(fox.code)
    })

    it('counts private rooms, and deletes those everyone closed the tab on', async () => {
      await fill(20)
      await db.sql`update rooms set is_public = false where id in ('full-0', 'full-1')`
      expect(await list()).toMatchObject({ full: true, rooms: { length: 18 } })
      expect((await call(db.sql, 'create', null, { nickname: 'Fox' })).status).toBe(409)

      await db.sql`
        update people set last_seen = statement_timestamp() - interval '601 seconds'
        where room_id in ('full-0', 'full-7')`
      expect((await list()).full).toBe(false)
      expect((await call(db.sql, 'create', null, { nickname: 'Fox' })).status).toBe(200)
      const left = await db.sql`select id from rooms where id in ('full-0', 'full-1', 'full-7')`
      expect(left.map((r) => r.id)).toEqual(['full-1'])
      expect(await db.sql`select 1 from people where room_id = 'full-7'`).toHaveLength(0)
    })
  })

  describe('join by code', () => {
    it('takes the code in any case, and gives one answer for a wrong one and a closed room', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', ` ${fox.code.toLowerCase()} `)
      expect((await viewOf(owl.token)).room).toMatchObject({ code: fox.code, hostId: fox.id })
      expect(await call(db.sql, 'join', null, { nickname: 'OWL', code: fox.code })).toEqual({
        status: 409,
        body: { error: 'nickname-taken' },
      })

      const notOpen = { status: 404, body: { error: 'room-not-open' } }
      const other = fox.code === 'BBBBB' ? 'CCCCC' : 'BBBBB'
      for (const code of [other, 'main', '', 42, null]) {
        expect(await call(db.sql, 'join', null, { nickname: 'Cat', code })).toEqual(notOpen)
      }
      await quiet(fox.code)
      expect(await call(db.sql, 'join', null, { nickname: 'Cat', code: fox.code })).toEqual(notOpen)
      await quiet(fox.code, '0 seconds')
      await leave(fox)
      await leave(owl)
      expect(await call(db.sql, 'join', null, { nickname: 'Cat', code: fox.code })).toEqual(notOpen)
    })
  })

  describe('removing someone', () => {
    const remove = (host: { token: string }, id: string) =>
      call(db.sql, 'host', host.token, { remove: id })
    const gone = (code: string) => ({
      status: 403,
      body: { error: 'removed', room: { code, name: 'Fox’s room' } },
    })

    it('frees the seat for the next in line and tells the one removed why', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      for (let i = 0; i < 4; i++) await call(db.sql, 'kitty', fox.token, { add: true })
      const late = await joinAs(db.sql, 'Late', fox.code)
      expect((await viewOf(late.token)).you!.status).toBe('watching')
      const before = (await viewOf(fox.token)).version

      expect(await remove(fox, owl.id)).toEqual({ status: 200, body: { version: before + 1 } })
      expect((await viewOf(late.token)).you!.status).toBe('seated')
      for (const name of ['view', 'heartbeat', 'tick', 'start', 'leave'] as const) {
        expect(await call(db.sql, name, owl.token)).toEqual(gone(fox.code))
      }
      expect(await call(db.sql, 'view', 'never-seen')).toMatchObject({ status: 401 })
    })

    it('keeps them out of that room only, whatever they call themselves', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      const cat = await createAs(db.sql, 'Cat')
      await remove(fox, owl.id)
      const join = (code: string, removed?: unknown) =>
        call(db.sql, 'join', null, { nickname: 'Elk', code, removed })
      expect(await join(fox.code, ['another', owl.token])).toEqual(gone(fox.code))
      expect((await join(cat.code, [owl.token])).status).toBe(200)
      // Someone new, or a browser that was cleared.
      expect((await join(fox.code, ['another'])).status).toBe(200)
      for (const bad of ['text', Array(51).fill('t')]) {
        expect((await join(fox.code, bad)).status).toBe(400)
      }
    })

    it('is for the host, between games, and for other people in seats', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      const notSeated = { status: 409, body: { error: 'not-seated' } }
      expect(await remove(owl, fox.id)).toEqual({ status: 403, body: { error: 'not-host' } })
      expect(await remove(fox, fox.id)).toEqual(notSeated)
      expect(await remove(fox, 'nobody')).toEqual(notSeated)
      await call(db.sql, 'kitty', fox.token, { add: true })
      const kitty = (await viewOf(fox.token)).room.people.find((p) => p.kitty)!
      expect(await remove(fox, kitty.id)).toEqual(notSeated)
      const body = { remove: owl.id, isPublic: true }
      expect((await call(db.sql, 'host', fox.token, body)).status).toBe(400)
      await call(db.sql, 'start', fox.token)
      const late = await joinAs(db.sql, 'Late', fox.code)
      expect(await remove(fox, owl.id)).toEqual({ status: 409, body: { error: 'game-running' } })
      expect((await viewOf(late.token)).room.people).toHaveLength(4)
    })

    it('never sends away whoever made the room, even once someone else is the host', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      const cat = await joinAs(db.sql, 'Cat', fox.code)
      await quiet(fox.code, '30 seconds')
      const seen = await viewOf(owl.token)
      expect(seen.room.hostId).toBe(owl.id)
      const makers = seen.room.people.filter((p) => p.madeRoom)
      expect(makers.map((p) => p.id)).toEqual([fox.id])

      const refused = { status: 409, body: { error: 'made-the-room' } }
      expect(await remove(owl, fox.id)).toEqual(refused)
      expect((await remove(owl, cat.id)).status).toBe(200)
      const back = await viewOf(fox.token)
      expect(back.room.hostId).toBe(fox.id)
      expect(back.room.people.map((p) => p.nickname)).toEqual(['Fox', 'Owl'])
    })

    it('keeps the maker’s room open when someone else starts a game there and leaves', async () => {
      const fox = await createAs(db.sql, 'Fox')
      await quiet(fox.code, '3 minutes')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      expect((await call(db.sql, 'start', owl.token)).status).toBe(200)
      await leave(owl)
      expect(await names()).toEqual(['Fox’s room'])
      const back = await viewOf(fox.token)
      expect(back).toMatchObject({
        game: null,
        room: { hostId: fox.id },
        you: { status: 'seated' },
      })
    })

    it('forgets them with the room', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await remove(fox, owl.id)
      await leave(fox)
      expect(await call(db.sql, 'view', owl.token)).toMatchObject({ status: 401 })
    })
  })

  describe('list', () => {
    it('shows each public room’s line, and nothing a browser shouldn’t have', async () => {
      const fox = await createAs(db.sql, 'Fox')
      await joinAs(db.sql, 'Owl', fox.code)
      expect((await call(db.sql, 'kitty', fox.token, { add: true })).status).toBe(200)
      const hidden = await createAs(db.sql, 'Cat')
      await db.sql`update rooms set is_public = false where code = ${hidden.code}`

      const reply = await call(db.sql, 'rooms')
      expect(reply).toEqual({
        status: 200,
        body: {
          rooms: [{ code: fox.code, name: 'Fox’s room', host: 'Fox', seats: 3, playing: false }],
          full: false,
          totals: { people: 3, games: 0, lobbies: 2 },
        },
      })
      await call(db.sql, 'start', fox.token)
      await joinAs(db.sql, 'Late', fox.code)
      const line = { code: fox.code, name: 'Fox’s room', host: 'Fox', seats: 3 }
      expect((await list()).rooms).toEqual([{ ...line, playing: true }])
      const over = { kind: 'over', winners: [fox.id], tie: false }
      await db.sql`
        update rooms set game = jsonb_set(game, '{phase}', ${db.sql.json(over)})
        where code = ${fox.code}`
      expect((await list()).rooms).toEqual([{ ...line, playing: false }])
    })

    it('finds one room by its code, private ones too', async () => {
      await createAs(db.sql, 'Owl')
      const fox = await createAs(db.sql, 'Fox')
      await joinAs(db.sql, 'Cat', fox.code)
      await db.sql`update rooms set is_public = false where code = ${fox.code}`
      const find = (code: string) => call(db.sql, 'rooms', null, { code })
      const found = { code: fox.code, name: 'Fox’s room', host: 'Fox', seats: 2, playing: false }
      for (const typed of [fox.code, ` ${fox.code.toLowerCase()} `]) {
        expect(await find(typed)).toEqual({ status: 200, body: found })
      }
      const notOpen = { status: 404, body: { error: 'room-not-open' } }
      for (const wrong of ['', 'AAAAA', fox.code.slice(1), 'main']) {
        expect(await find(wrong)).toEqual(notOpen)
      }
      await quiet(fox.code)
      expect(await find(fox.code)).toEqual(notOpen)
    })

    it('leaves a private room out until its host opens it', async () => {
      const made = await call(db.sql, 'create', null, { nickname: 'Fox', isPublic: false })
      const { token } = made.body
      const code = (await viewOf(token)).room.code!
      const owl = await joinAs(db.sql, 'Owl', code)
      expect((await viewOf(owl.token)).room.isPublic).toBe(false)
      expect(await names()).toEqual([])
      const before = (await viewOf(token)).version

      const set = (isPublic: unknown, by = token) => call(db.sql, 'host', by, { isPublic })
      expect(await set(true)).toEqual({ status: 200, body: { version: before + 1 } })
      expect(await names()).toEqual(['Fox’s room'])
      // Nothing to change, so nobody fetches the view again.
      expect(await set(true)).toEqual({ status: 200, body: { version: before + 1 } })
      expect((await set(false)).body).toEqual({ version: before + 2 })
      expect(await names()).toEqual([])
    })

    it('lets only the host switch it, and only between games', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      const hide = (token: string | null) => call(db.sql, 'host', token, { isPublic: false })
      expect(await hide(owl.token)).toEqual({ status: 403, body: { error: 'not-host' } })
      expect(await hide(null)).toEqual({ status: 401, body: { error: 'unknown-token' } })
      for (const body of [{ isPublic: 'no' }, { lobby: 'yes' }]) {
        expect((await call(db.sql, 'host', fox.token, body)).status).toBe(400)
      }
      expect((await call(db.sql, 'create', null, { nickname: 'Cat', isPublic: 1 })).status).toBe(
        400,
      )
      expect((await call(db.sql, 'start', fox.token)).status).toBe(200)
      expect(await hide(fox.token)).toEqual({ status: 409, body: { error: 'game-running' } })
      expect(await names()).toEqual(['Fox’s room'])
    })

    it('names the host the room itself names', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '30 seconds'
        where id = ${fox.id}`
      expect((await viewOf(owl.token)).room.hostId).toBe(owl.id)
      expect((await list()).rooms[0]).toMatchObject({ name: 'Fox’s room', host: 'Owl' })
    })

    it('puts the fullest open room first, then the ones playing or full, ties by age', async () => {
      const make = async (nickname: string, guests: number) => {
        const host = await createAs(db.sql, nickname)
        for (let i = 0; i < guests; i++) await joinAs(db.sql, `g${i}`, host.code)
        return host
      }
      await make('Full', 5)
      await make('One', 0)
      const playing = await make('Playing', 1)
      await call(db.sql, 'start', playing.token)
      await make('Three', 2)
      await make('AlsoOne', 0)
      expect(await names()).toEqual([
        'Three’s room',
        'One’s room',
        'AlsoOne’s room',
        'Full’s room',
        'Playing’s room',
      ])
    })

    it('leaves out a room everyone closed the tab on, kitties or not', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await createAs(db.sql, 'Owl')
      await call(db.sql, 'kitty', owl.token, { add: true })
      await quiet(fox.code)
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '601 seconds'
        where id = ${owl.id}`
      expect(await names()).toEqual([])
      await quiet(owl.code, '9 minutes')
      expect(await names()).toEqual(['Owl’s room'])
    })
  })

  describe('totals', () => {
    const totals = async () => (await list()).totals
    const start = async (host: { token: string }) =>
      expect((await call(db.sql, 'start', host.token)).status).toBe(200)

    it('counts players and people watching, in public and private rooms, but no kitties', async () => {
      expect(await totals()).toEqual({ people: 0, games: 0, lobbies: 0 })
      const fox = await createAs(db.sql, 'Fox')
      await joinAs(db.sql, 'Owl', fox.code)
      expect((await call(db.sql, 'kitty', fox.token, { add: true })).status).toBe(200)
      await start(fox)
      for (let i = 0; i < 4; i++) await joinAs(db.sql, `late${i}`, fox.code)
      const statuses = await db.sql`select distinct status from people order by status`
      expect(statuses.map((row) => row.status)).toEqual(['seated', 'waiting', 'watching'])
      expect(await totals()).toEqual({ people: 6, games: 1, lobbies: 0 })
      const cat = await createAs(db.sql, 'Cat')
      await db.sql`update rooms set is_public = false where code = ${cat.code}`
      expect(await totals()).toEqual({ people: 7, games: 1, lobbies: 1 })
    })

    it('leaves out someone who left the game, and calls a finished one a lobby', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await joinAs(db.sql, 'Cat', fox.code)
      await start(fox)
      await leave(owl)
      expect(await totals()).toEqual({ people: 2, games: 1, lobbies: 0 })
      const over = { kind: 'over', winners: [fox.id], tie: false }
      await db.sql`update rooms set game = jsonb_set(game, '{phase}', ${db.sql.json(over)})`
      expect(await totals()).toEqual({ people: 2, games: 0, lobbies: 1 })
    })

    it('drops people away for 20 seconds, and a room once all of its people are', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await createAs(db.sql, 'Cat')
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '15 seconds'
        where id = ${owl.id}`
      expect(await totals()).toEqual({ people: 3, games: 0, lobbies: 2 })
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '21 seconds'
        where id = ${owl.id}`
      expect(await totals()).toEqual({ people: 2, games: 0, lobbies: 2 })
      await quiet(fox.code, '21 seconds')
      expect(await names()).toContain('Fox’s room')
      expect(await totals()).toEqual({ people: 1, games: 0, lobbies: 1 })
    })
  })

  describe('closing', () => {
    it('closes in the lobby as soon as the last person leaves, with and without kitties', async () => {
      for (const kitties of [0, 2]) {
        const fox = await createAs(db.sql, 'Fox')
        const owl = await joinAs(db.sql, 'Owl', fox.code)
        for (let i = 0; i < kitties; i++) await call(db.sql, 'kitty', fox.token, { add: true })
        await leave(fox)
        expect(await roomExists(fox.code)).toBe(true)
        await leave(owl)
        expect(await roomExists(fox.code)).toBe(false)
        expect(await db.sql`select 1 from people`).toHaveLength(0)
        expect((await call(db.sql, 'view', owl.token)).status).toBe(401)
      }
    })

    it('closes mid-game as soon as the last person leaves, with and without kitties', async () => {
      for (const kitties of [0, 2]) {
        const fox = await createAs(db.sql, 'Fox')
        const owl = await joinAs(db.sql, 'Owl', fox.code)
        for (let i = 0; i < kitties; i++) await call(db.sql, 'kitty', fox.token, { add: true })
        expect((await call(db.sql, 'start', fox.token)).status).toBe(200)
        await leave(fox)
        expect((await viewOf(owl.token)).game).not.toBeNull()
        await leave(owl)
        expect(await roomExists(fox.code)).toBe(false)
        expect(await db.sql`select 1 from people`).toHaveLength(0)
      }
    })

    it('seats the people watching when every player leaves a game', async () => {
      for (const kitties of [0, 2]) {
        const fox = await createAs(db.sql, 'Fox')
        const owl = await joinAs(db.sql, 'Owl', fox.code)
        for (let i = 0; i < kitties; i++) await call(db.sql, 'kitty', fox.token, { add: true })
        await call(db.sql, 'start', fox.token)
        const cat = await joinAs(db.sql, 'Cat', fox.code)
        await leave(fox)
        await leave(owl)
        const view = await viewOf(cat.token)
        expect(view).toMatchObject({
          room: { code: fox.code, name: 'Fox’s room', hostId: cat.id },
          you: { status: 'seated' },
          game: null,
        })
        expect(view.room.people).toHaveLength(1 + kitties)
        await leave(cat)
        expect(await roomExists(fox.code)).toBe(false)
      }
    })

    it('is over for its people too once nobody was seen for 10 minutes', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await quiet(fox.code, '9 minutes')
      expect((await call(db.sql, 'heartbeat', fox.token)).status).toBe(200)
      // Fox is back, so the room lives on, without Owl.
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '601 seconds'
        where id = ${owl.id}`
      expect((await viewOf(fox.token)).room.people.map((p) => p.nickname)).toEqual(['Fox'])

      await quiet(fox.code)
      const unknown = { status: 401, body: { error: 'unknown-token' } }
      for (const name of ['view', 'heartbeat', 'tick', 'start', 'leave'] as const) {
        expect(await call(db.sql, name, fox.token)).toEqual(unknown)
      }
    })

    it('waits in the lobby for a host who is away sending the link, seat and all', async () => {
      const fox = await createAs(db.sql, 'Fox')
      await quiet(fox.code, '9 minutes')
      expect(await names()).toEqual(['Fox’s room'])
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      expect((await viewOf(owl.token)).room.hostId).toBe(owl.id)
      const back = await viewOf(fox.token)
      expect(back.room.hostId).toBe(fox.id)
      expect(back.room.people.map((p) => p.nickname)).toEqual(['Fox', 'Owl'])
    })

    it('waits 2 minutes, not 10, once a game is on', async () => {
      const fox = await createAs(db.sql, 'Fox')
      await joinAs(db.sql, 'Owl', fox.code)
      await call(db.sql, 'start', fox.token)
      await quiet(fox.code, '90 seconds')
      expect(await names()).toEqual(['Fox’s room'])
      await quiet(fox.code, '121 seconds')
      expect(await names()).toEqual([])
      expect((await call(db.sql, 'view', fox.token)).status).toBe(401)
    })

    it('waits 2 minutes on the results, and 10 again after Back to lobby', async () => {
      const fox = await createAs(db.sql, 'Fox')
      await joinAs(db.sql, 'Owl', fox.code)
      await call(db.sql, 'start', fox.token)
      await db.sql`update rooms set game = jsonb_set(game, '{phase}', ${db.sql.json({
        kind: 'over',
        winners: [fox.id],
        tie: false,
      })})`
      await quiet(fox.code, '121 seconds')
      expect(await names()).toEqual([])
      expect((await call(db.sql, 'join', null, { nickname: 'Cat', code: fox.code })).status).toBe(
        404,
      )

      await quiet(fox.code, '0 seconds')
      expect((await call(db.sql, 'host', fox.token, { lobby: true })).status).toBe(200)
      await quiet(fox.code, '9 minutes')
      expect(await names()).toEqual(['Fox’s room'])
      expect((await viewOf(fox.token)).room.people).toHaveLength(2)
    })

    it('is over with only a kitty, or someone who just left the game, still fresh', async () => {
      const notOpen = { status: 404, body: { error: 'room-not-open' } }
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await call(db.sql, 'kitty', fox.token, { add: true })
      await call(db.sql, 'start', fox.token)
      await leave(owl)
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '121 seconds'
        where id = ${fox.id}`
      const fresh = await db.sql`
        select status from people where last_seen > statement_timestamp() - interval '1 minute'
        order by status`
      expect(fresh.map((p) => p.status)).toEqual(['left', 'seated'])
      expect(await call(db.sql, 'join', null, { nickname: 'Cat', code: fox.code })).toEqual(notOpen)
      expect((await call(db.sql, 'view', fox.token)).status).toBe(401)
    })
  })
})
