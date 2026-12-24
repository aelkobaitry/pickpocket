import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { cardDef } from '../../src/game/index.js'
import type { PlayerView } from '../../src/game/index.js'
import type { RoomView } from '../../src/live/protocol.js'
import { clock } from '../cycle.js'
import { KITTY_NAMES } from '../kitty.js'
import { call, createTestDatabase, DATABASE_URL, joinAs } from './harness.js'
import type { TestDatabase } from './harness.js'

describe.skipIf(!DATABASE_URL)('kitties against Postgres', () => {
  let db: TestDatabase
  let t = 0
  const realNow = clock.now

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
    t = 1_900_000_000_000
    clock.now = () => t
  })
  afterEach(() => {
    clock.now = realNow
  })

  const viewOf = async (token: string | null) =>
    (await call(db.sql, 'view', token)).body as RoomView
  const add = (token: string) => call(db.sql, 'kitty', token, { add: true })
  const kittiesIn = (view: RoomView) => view.room.people.filter((p) => p.kitty)

  it('fills the table one at a time when the taps race, then refuses', async () => {
    const host = await joinAs(db.sql, 'host')
    const replies = await Promise.all(Array.from({ length: 7 }, () => add(host.token)))
    expect(replies.filter((r) => r.status === 200)).toHaveLength(5)
    expect(replies.filter((r) => r.status !== 200).map((r) => r.body.error)).toEqual([
      'table-full',
      'table-full',
    ])
    const view = await viewOf(host.token)
    const names = kittiesIn(view).map((p) => p.nickname)
    expect(new Set(names).size).toBe(5)
    for (const name of names) expect(KITTY_NAMES).toContain(name)
    expect(view.room.people.every((p) => p.status === 'seated')).toBe(true)
  })

  it('refuses guests, strangers and bad bodies, and removes only kitties', async () => {
    const host = await joinAs(db.sql, 'host')
    const guest = await joinAs(db.sql, 'guest')
    expect(await add(guest.token)).toEqual({ status: 403, body: { error: 'not-host' } })
    expect((await call(db.sql, 'kitty', null, { add: true })).status).toBe(401)
    for (const body of [{}, { add: false }, { add: true, remove: 'x' }, { remove: 7 }]) {
      expect(await call(db.sql, 'kitty', host.token, body)).toEqual({
        status: 400,
        body: { error: 'bad-request' },
      })
    }
    await add(host.token)
    const [kitty] = kittiesIn(await viewOf(host.token))
    expect(await call(db.sql, 'kitty', host.token, { remove: guest.id })).toEqual({
      status: 409,
      body: { error: 'not-a-kitty' },
    })
    expect((await call(db.sql, 'kitty', host.token, { remove: kitty.id })).status).toBe(200)
    expect((await viewOf(host.token)).room.people.map((p) => p.nickname)).toEqual(['host', 'guest'])
  })

  it('never goes quiet or hosts, and leaves with the last person', async () => {
    const host = await joinAs(db.sql, 'host')
    await add(host.token)
    await db.sql`update people set last_seen = statement_timestamp() - interval '10 minutes'`
    const view = await viewOf(host.token)
    expect(kittiesIn(view)).toMatchObject([{ away: false, isHost: false }])
    expect(view.room.hostId).toBe(host.id)
    await call(db.sql, 'leave', host.token)
    expect(await db.sql`select 1 from people`).toHaveLength(0)
  })

  it('leaving a game against kitties empties the table for a new one', async () => {
    const host = await joinAs(db.sql, 'host')
    await add(host.token)
    expect((await call(db.sql, 'start', host.token)).status).toBe(200)
    await call(db.sql, 'leave', host.token)
    const [room] = await db.sql`select game, seat_names from rooms`
    expect(room).toEqual({ game: null, seat_names: null })
    expect((await joinAs(db.sql, 'host')).id).not.toBe(host.id)
  })

  it('plays a whole game against three kitties with one browser, however many ask at once', async () => {
    const host = await joinAs(db.sql, 'host')
    for (let i = 0; i < 3; i++) await add(host.token)
    await call(db.sql, 'start', host.token)
    let kittyMoves = 0
    for (let step = 0; ; step++) {
      expect(step).toBeLessThan(1_500)
      const game = (await viewOf(host.token)).game as PlayerView
      expect(game.seats.some((s) => s.away)).toBe(false)
      const { phase } = game
      if (phase.kind === 'over') break
      if (phase.kind === 'play' && game.turn.seat === host.id) {
        const card = game.hand![0]
        const target = game.seats.find((s) => s.id !== host.id && !s.out && !s.shielded)?.id
        const aimed = cardDef(card.kind).targeting === 'player' && target ? { target } : {}
        const reply = await call(db.sql, 'action', host.token, {
          action: { type: 'play', cardId: card.id, ...aimed },
        })
        expect(reply.status, JSON.stringify(reply.body)).toBe(200)
        continue
      }
      if (phase.kind === 'choice' && phase.mine) {
        const { mine } = phase
        const action =
          mine.kind === 'rarity'
            ? { type: 'pickRarity', rarity: 'common' }
            : mine.kind === 'cards'
              ? { type: 'choose', cardIds: mine.cards.slice(0, mine.count).map((c) => c.id) }
              : {
                  type: 'choose',
                  spots: mine.picks.map((p) => Array.from({ length: p.count }, (_, i) => i)),
                }
        const reply = await call(db.sql, 'action', host.token, { action })
        expect(reply.status, JSON.stringify(reply.body)).toBe(200)
        continue
      }
      const [{ version: before }] = await db.sql`select version from rooms`
      const due = phase.kittyAt ?? phase.deadline
      t = due - 1
      await call(db.sql, 'tick', host.token)
      expect((await db.sql`select version from rooms`)[0].version).toBe(before)
      t = due + 250
      // Several browsers, or one that retries, all ask for the same move.
      await Promise.all([
        call(db.sql, 'tick', host.token),
        call(db.sql, 'tick'),
        call(db.sql, 'view'),
      ])
      const [{ version: after }] = await db.sql`select version from rooms`
      expect(Number(after)).toBe(Number(before) + 1)
      if (phase.kittyAt !== undefined) kittyMoves++
    }
    expect(kittyMoves).toBeGreaterThan(5)
    const again = await call(db.sql, 'start', host.token)
    expect(again.status).toBe(200)
  }, 120_000)
})
