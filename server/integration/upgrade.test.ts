import { readdirSync, readFileSync } from 'node:fs'
import { join as joinPath } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newGame, parseDeck } from '../../src/game/index.js'
import { DECK_FILE } from '../deck.js'
import { hashToken } from '../token.js'
import { call, createAs, createTestDatabase, DATABASE_URL } from './harness.js'
import type { TestDatabase } from './harness.js'

const ROOT = joinPath(import.meta.dirname, '../..')
const MIGRATIONS = joinPath(ROOT, 'supabase/migrations')
// The first migration of release 3; the ones after it come along.
const RELEASE_3 = readdirSync(MIGRATIONS)
  .filter((file) => file >= '20261227120000_rooms.sql')
  .sort()

const status = (code: number, error: string) => ({ status: code, body: { error } })
const FORGOTTEN = status(401, 'unknown-token')
const OLD_PAGE = status(410, 'old-page')

// Release 3 reaches the live game as code and schema separately, in either order.
describe.skipIf(!DATABASE_URL)('a database from release 2.2', () => {
  let db: TestDatabase
  const ids = [crypto.randomUUID(), crypto.randomUUID()]
  const tokens = ['ace-token', 'fox-token']

  // Two people in a game in the one room there was.
  beforeEach(async () => {
    db = await createTestDatabase(RELEASE_3[0])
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
  }, 30_000)
  afterEach(async () => {
    await db?.drop()
  })

  const migrate = async () => {
    for (const file of RELEASE_3) await db.sql.file(joinPath(MIGRATIONS, file))
  }

  // What a tab still open on release 2.2 asks once the new code answers it.
  async function expectOldTabStartsAfresh() {
    for (const token of tokens) {
      expect(await call(db.sql, 'view', token)).toEqual(FORGOTTEN)
      expect(await call(db.sql, 'action', token, { action: { type: 'endTurn' } })).toEqual(
        FORGOTTEN,
      )
      expect(await call(db.sql, 'leave', token)).toEqual(FORGOTTEN)
    }
    expect(await call(db.sql, 'view')).toEqual(OLD_PAGE)
    expect(await call(db.sql, 'join', null, { nickname: 'Ace' })).toEqual(OLD_PAGE)
  }

  it('leaves nothing behind when the new code comes first', async () => {
    await expectOldTabStartsAfresh()
    // Its check-ins find nothing due and say so; the next view above is what ends it.
    expect((await call(db.sql, 'heartbeat', tokens[0])).status).toBe(200)
    // No rooms yet: these fail for as long as the schema is on its way, and only then.
    expect((await call(db.sql, 'rooms')).status).toBe(500)
    expect((await call(db.sql, 'create', null, { nickname: 'Owl' })).status).toBe(500)
    await migrate()
    expect((await call(db.sql, 'rooms')).body).toEqual({
      rooms: [],
      full: false,
      totals: { people: 0, games: 0, lobbies: 0 },
    })
    const owl = await createAs(db.sql, 'Owl')
    expect((await call(db.sql, 'view', owl.token)).body.room.people).toHaveLength(1)
    await expectOldTabStartsAfresh()
  })

  it('takes the old room and the people in it away', async () => {
    await migrate()
    expect(await db.sql`select id from rooms`).toHaveLength(0)
    expect(await db.sql`select id from people`).toHaveLength(0)
    await expectOldTabStartsAfresh()
    for (const name of ['heartbeat', 'tick'] as const) {
      expect(await call(db.sql, name, tokens[0])).toEqual(FORGOTTEN)
    }
  })

  // The statements release 2.2 sends, copied from its server/cycle.ts.
  const release22 = {
    selectRoom: () =>
      db.sql`select version, game, seat_names, game_number from rooms where id = 'main' for update`,
    selectPeople: () => db.sql`
      select id, nickname, token_hash, status, seat_order,
        last_seen < statement_timestamp() - interval '20 seconds' as away,
        last_seen < statement_timestamp() - interval '2 minutes' as stale
      from people
      where room_id = 'main'
      order by joined_at, id`,
    async join(nickname: string) {
      const [room] = await this.selectRoom()
      const saved = await db.sql`
        update rooms set
          game = ${room.game},
          seat_names = ${room.seat_names},
          game_number = ${room.game_number},
          version = version + 1,
          updated_at = now()
        where id = 'main' and version = ${room.version}
        returning version`
      expect(saved).toHaveLength(1)
      await db.sql`
        insert into people (id, room_id, nickname, token_hash, status, seat_order)
        values (${crypto.randomUUID()}, 'main', ${nickname}, ${hashToken(nickname)}, 'seated',
          nextval('people_seat_order_seq'))`
    },
  }

  // Exactly what docs/releases.md tells the owner to run before a rollback to release 2.2.
  const restoreStep = () => {
    const doc = readFileSync(joinPath(ROOT, 'docs/releases.md'), 'utf8')
    const blocks = [...doc.matchAll(/```sql\n(.*?)```/gs)].map((match) => match[1])
    expect(blocks).toHaveLength(1)
    return blocks[0]
  }

  it('is ready for release 2.2 again after the step in docs/releases.md', async () => {
    await migrate()
    const owl = await createAs(db.sql, 'Owl')
    // Release 2.2 says "The room row is missing" to everyone until then, and saves nothing.
    expect(await release22.selectRoom()).toHaveLength(0)

    await db.sql.unsafe(restoreStep())
    expect(await release22.selectRoom()).toEqual([
      { version: '0', game: null, seat_names: null, game_number: 0 },
    ])
    await release22.join('Cat')
    // Run twice, it changes nothing.
    await db.sql.unsafe(restoreStep())
    expect(await release22.selectRoom()).toMatchObject([{ version: '1' }])
    expect(await release22.selectPeople()).toMatchObject([{ nickname: 'Cat', status: 'seated' }])
    expect((await call(db.sql, 'view', owl.token)).status).toBe(200)
  })

  it('goes on to release 3 once more from there, where the old room is one like any other', async () => {
    await migrate()
    await db.sql.unsafe(restoreStep())
    await release22.join('Cat')
    const view = (await call(db.sql, 'view', 'Cat')).body
    expect(view).toMatchObject({ room: { isPublic: false }, you: { nickname: 'Cat' } })
    expect((await call(db.sql, 'rooms')).body.rooms).toEqual([])
    expect((await call(db.sql, 'leave', 'Cat')).status).toBe(200)
    expect(await release22.selectRoom()).toHaveLength(0)
  })
})
