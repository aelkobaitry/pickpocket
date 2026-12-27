import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createRoom } from '../rooms.js'
import { hashToken, newToken } from '../token.js'
import { call, createAs, createTestDatabase, DATABASE_URL, joinAs } from './harness.js'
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
  const quiet = (code: string, ago = '121 seconds') =>
    db.sql`
      update people set last_seen = statement_timestamp() - ${ago}::interval
      where room_id = (select id from rooms where code = ${code})`
  const leave = async (person: { token: string }) =>
    expect((await call(db.sql, 'leave', person.token)).status).toBe(200)
  // Rooms with one seated person each, without going through create.
  const fill = (count: number) =>
    db.sql.begin(async (tx) => {
      for (let i = 0; i < count; i++) {
        const id = `full-${i}`
        const code = `BB${LETTERS[Math.floor(i / 400)]}${LETTERS[Math.floor(i / 20) % 20]}${LETTERS[i % 20]}`
        await tx`insert into rooms (id, code, name) values (${id}, ${code}, ${id})`
        await tx`
          insert into people (room_id, nickname, token_hash, status, seat_order)
          values (${id}, 'someone', sha256(${id}::bytea), 'seated', nextval('people_seat_order_seq'))`
      }
    })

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
      expect((await call(db.sql, 'view')).body.room.people).toEqual([])
    })

    it('refuses a bad nickname and makes no room', async () => {
      expect(await call(db.sql, 'create', null, { nickname: ' ' })).toEqual({
        status: 400,
        body: { error: 'bad-nickname' },
      })
      expect(await db.sql`select 1 from rooms where code is not null`).toHaveLength(0)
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
      await createRoom(db.sql, creator(), pick)
      await createRoom(db.sql, creator(), pick)
      const codes = await db.sql`select code from rooms where code is not null order by code`
      expect(codes.map((r) => r.code)).toEqual(['BBBBB', 'CCCCC'])
    })

    it('makes exactly 20 rooms when two people create at 19', async () => {
      await fill(19)
      expect((await list()).full).toBe(false)
      const replies = await Promise.all([
        call(db.sql, 'create', null, { nickname: 'Fox' }),
        call(db.sql, 'create', null, { nickname: 'Owl' }),
      ])
      expect(replies.map((r) => r.status).sort()).toEqual([200, 409])
      expect(replies.find((r) => r.status === 409)!.body).toEqual({ error: 'too-many-rooms' })
      expect(await db.sql`select 1 from rooms where code is not null`).toHaveLength(20)
      expect((await list()).full).toBe(true)
    })

    it('counts private rooms, and deletes those everyone closed the tab on', async () => {
      await fill(20)
      await db.sql`update rooms set is_public = false where id in ('full-0', 'full-1')`
      expect(await list()).toMatchObject({ full: true, rooms: { length: 18 } })
      expect((await call(db.sql, 'create', null, { nickname: 'Fox' })).status).toBe(409)

      await db.sql`
        update people set last_seen = statement_timestamp() - interval '121 seconds'
        where room_id in ('full-0', 'full-7')`
      expect((await list()).full).toBe(false)
      expect((await call(db.sql, 'create', null, { nickname: 'Fox' })).status).toBe(200)
      const left = await db.sql`select id from rooms where id in ('full-0', 'full-1', 'full-7')`
      expect(left.map((r) => r.id)).toEqual(['full-1'])
      expect(await db.sql`select 1 from people where room_id = 'full-7'`).toHaveLength(0)
    })

    it('leaves the main room out of the count, the list and the clean-up', async () => {
      await joinAs(db.sql, 'Ace')
      await db.sql`update people set last_seen = statement_timestamp() - interval '1 hour'`
      await fill(19)
      expect((await call(db.sql, 'create', null, { nickname: 'Fox' })).status).toBe(200)
      expect((await list()).rooms).toHaveLength(20)
      expect(await db.sql`select 1 from people where nickname = 'Ace'`).toHaveLength(1)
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
        },
      })
      await call(db.sql, 'start', fox.token)
      await joinAs(db.sql, 'Late', fox.code)
      expect((await list()).rooms).toEqual([
        { code: fox.code, name: 'Fox’s room', host: 'Fox', seats: 3, playing: true },
      ])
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
        update people set last_seen = statement_timestamp() - interval '121 seconds'
        where id = ${owl.id}`
      expect(await names()).toEqual([])
      await quiet(owl.code, '119 seconds')
      expect(await names()).toEqual(['Owl’s room'])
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

    it('is over for its people too once nobody was seen for 2 minutes', async () => {
      const fox = await createAs(db.sql, 'Fox')
      const owl = await joinAs(db.sql, 'Owl', fox.code)
      await quiet(fox.code, '119 seconds')
      expect((await call(db.sql, 'heartbeat', fox.token)).status).toBe(200)
      // Fox is back, so the room lives on, without Owl.
      await db.sql`
        update people set last_seen = statement_timestamp() - interval '121 seconds'
        where id = ${owl.id}`
      expect((await viewOf(fox.token)).room.people.map((p) => p.nickname)).toEqual(['Fox'])

      await quiet(fox.code)
      const unknown = { status: 401, body: { error: 'unknown-token' } }
      for (const name of ['view', 'heartbeat', 'tick', 'start', 'leave'] as const) {
        expect(await call(db.sql, name, fox.token)).toEqual(unknown)
      }
    })
  })
})
