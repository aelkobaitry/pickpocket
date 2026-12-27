import { readdirSync } from 'node:fs'
import { join as joinPath } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { newGame, parseDeck } from '../../src/game/index.js'
import { DECK_FILE } from '../deck.js'
import { hashToken } from '../token.js'
import { call, createTestDatabase, DATABASE_URL } from './harness.js'
import type { TestDatabase } from './harness.js'

// The first migration of release 3; the ones after it come along.
const ROOMS_MIGRATION = '20261227120000_rooms.sql'
const MIGRATIONS = joinPath(import.meta.dirname, '../../supabase/migrations')

// Release 3 reaches the live game as code and schema separately, so each must work beside the other.
describe.skipIf(!DATABASE_URL)('a database from release 2.2', () => {
  let db: TestDatabase
  // Stays without the migration.
  let older: TestDatabase
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  const tokens = ['ace-token', 'fox-token']

  beforeAll(async () => {
    older = await createTestDatabase(ROOMS_MIGRATION)
    db = await createTestDatabase(ROOMS_MIGRATION)
    const game = newGame(ids, [1, 2, 3, 4], Date.now(), parseDeck(DECK_FILE))
    await db.sql`
      update rooms set version = 41, game = ${db.sql.json(game as never)},
        seat_names = ${db.sql.json({ [ids[0]]: 'Ace', [ids[1]]: 'Fox' })}, game_number = 3
      where id = 'main'`
    for (const [i, nickname] of ['Ace', 'Fox'].entries()) {
      await db.sql`
        insert into people (id, room_id, nickname, token_hash, status, seat_order)
        values (${ids[i]}, 'main', ${nickname}, ${hashToken(tokens[i])}, 'seated',
          nextval('people_seat_order_seq'))`
    }
    const release3 = readdirSync(MIGRATIONS).filter((file) => file >= ROOMS_MIGRATION)
    for (const file of release3.sort()) await db.sql.file(joinPath(MIGRATIONS, file))
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
    await older?.drop()
  })

  it('serves the new code before the new columns arrive', async () => {
    await call(older.sql, 'join', null, { nickname: 'Ace' })
    const fox = (await call(older.sql, 'join', null, { nickname: 'Fox' })).body
    const view = await call(older.sql, 'view', fox.token)
    expect(view).toMatchObject({
      status: 200,
      body: {
        room: { id: 'main', code: null, name: null, isPublic: true },
        you: { id: fox.you.id },
      },
    })
    expect((await call(older.sql, 'view')).status).toBe(200)
    expect((await call(older.sql, 'heartbeat', fox.token)).status).toBe(200)
    expect((await call(older.sql, 'tick')).status).toBe(200)
    expect((await call(older.sql, 'leave', fox.token)).status).toBe(200)
    // Nobody can have been removed yet, so a token that is gone is only unknown.
    for (const name of ['view', 'leave'] as const) {
      expect(await call(older.sql, name, fox.token)).toEqual({
        status: 401,
        body: { error: 'unknown-token' },
      })
    }
  })

  it('carries its running game on after them', async () => {
    const view = (await call(db.sql, 'view', tokens[0])).body
    expect(view).toMatchObject({
      version: 41,
      room: { id: 'main', code: null, name: null, gameNumber: 3 },
      you: { nickname: 'Ace', status: 'seated' },
    })
    expect(view.game.hand.length).toBeGreaterThan(0)
    const order = view.game.hand.map((card: { id: string }) => card.id).reverse()
    const action = { type: 'arrange', order }
    expect(await call(db.sql, 'action', tokens[0], { action })).toEqual({
      status: 200,
      body: { version: 42 },
    })
  })

  // The statements release 2.2 sends, copied from its server/cycle.ts.
  it('still takes the statements of release 2.2, before and after a rollback', async () => {
    await call(db.sql, 'create', null, { nickname: 'Owl' })
    await db.sql.begin(async (tx) => {
      const [room] =
        await tx`select version, game, seat_names, game_number from rooms where id = 'main' for update`
      const people = await tx`
        select id, nickname, token_hash, status, seat_order,
          last_seen < statement_timestamp() - interval '20 seconds' as away,
          last_seen < statement_timestamp() - interval '2 minutes' as stale
        from people
        where room_id = 'main'
        order by joined_at, id`
      expect(people.map((p) => p.nickname)).toEqual(['Ace', 'Fox'])
      const saved = await tx`
        update rooms set
          game = ${tx.json(room.game)},
          seat_names = ${tx.json(room.seat_names)},
          game_number = ${room.game_number},
          version = version + 1,
          updated_at = now()
        where id = 'main' and version = ${room.version}
        returning version`
      expect(saved).toHaveLength(1)
      await tx`
        insert into people (id, room_id, nickname, token_hash, status, seat_order)
        values (${crypto.randomUUID()}, 'main', 'Cat', ${hashToken('cat')}, 'waiting', null)`
    })
    expect((await call(db.sql, 'view', 'cat')).body.room.people).toHaveLength(3)
  })
})
