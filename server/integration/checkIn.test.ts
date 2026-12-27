import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Sql } from 'postgres'
import { clock } from '../cycle.js'
import { createSql } from '../db.js'
import { call, createAs, createTestDatabase, DATABASE_URL, joinAs } from './harness.js'
import type { TestDatabase } from './harness.js'
import type { RoomView } from '../../src/live/protocol.js'

describe.skipIf(!DATABASE_URL)('check-ins against Postgres', () => {
  let db: TestDatabase
  let watched: Sql
  let gamesRead = 0
  const realNow = clock.now
  let now = 1_000_000

  beforeAll(async () => {
    db = await createTestDatabase()
    const url = new URL(DATABASE_URL!)
    url.pathname = `/${db.name}`
    watched = createSql(url.toString(), {
      transform: {
        row: (row) => {
          if ('game' in row) gamesRead++
          return row
        },
      },
    })
  }, 30_000)
  afterAll(async () => {
    clock.now = realNow
    await watched?.end()
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
    now = 1_000_000
    clock.now = () => now
  })

  const viewOf = async (token: string) => (await call(db.sql, 'view', token)).body as RoomView
  const lastSeen = (id: string, ago: string) =>
    db.sql`
      update people set last_seen = statement_timestamp() - ${ago}::interval where id = ${id}`
  // What the call answered, and whether a game came back from the database for it.
  async function checkIn(name: 'heartbeat' | 'tick', token: string, hidden = false) {
    gamesRead = 0
    const reply = await call(watched, name, token, {}, hidden)
    expect(reply.status).toBe(200)
    return { version: reply.body.version as number, readGame: gamesRead > 0 }
  }

  async function game(kitties = 0) {
    const ace = await createAs(db.sql, 'Ace')
    const fox = await joinAs(db.sql, 'Fox', ace.code)
    for (let i = 0; i < kitties; i++) await call(db.sql, 'kitty', ace.token, { add: true })
    expect((await call(db.sql, 'start', ace.token)).status).toBe(200)
    return { ace, fox, view: await viewOf(ace.token) }
  }

  it('never reads the game while nothing is due, and still keeps its person seen', async () => {
    const { ace, fox, view } = await game()
    await lastSeen(ace.id, '30 seconds')
    for (const name of ['heartbeat', 'tick'] as const) {
      expect(await checkIn(name, ace.token)).toEqual({ version: view.version, readGame: false })
    }
    const people = (await viewOf(fox.token)).room.people
    expect(people.find((p) => p.id === ace.id)!.away).toBe(false)
  })

  it('never reads a finished game', async () => {
    const { ace, view } = await game()
    await db.sql`
      update rooms set game = jsonb_set(game, '{phase}', ${db.sql.json({ kind: 'over', winners: [ace.id], tie: false })})
      where code = ${ace.code}`
    expect(await checkIn('heartbeat', ace.token)).toEqual({
      version: view.version,
      readGame: false,
    })
  })

  it('plays a turn that ran out', async () => {
    const { ace, view } = await game()
    now = (view.game!.phase as { deadline: number }).deadline
    now -= 1
    expect(await checkIn('heartbeat', ace.token)).toMatchObject({ readGame: false })
    now += 1
    const late = await checkIn('heartbeat', ace.token)
    expect(late).toEqual({ version: view.version + 1, readGame: true })
    expect((await viewOf(ace.token)).game!.log.length).toBeGreaterThan(view.game!.log.length)
  })

  it('moves a kitty when its moment comes, once', async () => {
    const { ace, fox } = await game(2)
    let view = await viewOf(ace.token)
    // People's turns run out until a kitty has one.
    for (let i = 0; !('kittyAt' in view.game!.phase); i++) {
      expect(i).toBeLessThan(50)
      now = (view.game!.phase as { deadline: number }).deadline
      await checkIn('tick', ace.token)
      view = await viewOf(ace.token)
    }
    now = view.game!.phase.kittyAt!
    const moved = await checkIn('heartbeat', fox.token)
    expect(moved.version).toBeGreaterThan(view.version)
    expect(await checkIn('heartbeat', ace.token)).toEqual({ ...moved, readGame: false })
  })

  it('marks a player who came back, but not from a hidden tab', async () => {
    const { ace, fox, view } = await game()
    await db.sql`
      update rooms set game = jsonb_set(jsonb_set(game, '{seats,0,away}', 'true'),
        '{seats,1,away}', 'true')
      where code = ${ace.code}`
    expect(await checkIn('heartbeat', fox.token, true)).toMatchObject({ readGame: false })
    expect((await checkIn('heartbeat', fox.token)).version).toBe(view.version + 1)
    const seats = (await viewOf(ace.token)).game!.seats
    expect(seats.find((s) => s.id === fox.id)!.away).toBe(false)
  })

  it('drops a quiet watcher after 2 minutes, mid-game too', async () => {
    const { ace, view } = await game()
    const late = await joinAs(db.sql, 'Late', ace.code)
    await lastSeen(late.id, '90 seconds')
    expect(await checkIn('heartbeat', ace.token)).toMatchObject({ readGame: false })
    await lastSeen(late.id, '121 seconds')
    expect((await checkIn('heartbeat', ace.token)).version).toBe(view.version + 2)
    expect((await viewOf(ace.token)).room.people.map((p) => p.nickname)).not.toContain('Late')
  })

  it('fills the seat of someone who went quiet in the lobby', async () => {
    const ace = await createAs(db.sql, 'Ace')
    const guests = []
    for (let i = 0; i < 6; i++) guests.push(await joinAs(db.sql, `g${i}`, ace.code))
    await lastSeen(guests[0].id, '9 minutes')
    await checkIn('heartbeat', ace.token)
    expect((await viewOf(guests[5].token)).you!.status).toBe('watching')
    await lastSeen(guests[0].id, '601 seconds')
    await checkIn('heartbeat', ace.token)
    expect((await viewOf(guests[5].token)).you!.status).toBe('seated')
  })

  it('ends a game its last player went quiet in, and seats the watcher', async () => {
    const { ace, fox } = await game()
    const late = await joinAs(db.sql, 'Late', ace.code)
    await call(db.sql, 'leave', fox.token)
    await lastSeen(ace.id, '121 seconds')
    await checkIn('heartbeat', late.token)
    expect(await viewOf(late.token)).toMatchObject({ game: null, you: { status: 'seated' } })
  })

  it('clears a game saved under older rules', async () => {
    const { ace } = await game()
    await db.sql`update rooms set game = jsonb_set(game, '{rules}', '1') where code = ${ace.code}`
    await checkIn('heartbeat', ace.token)
    const [room] = await db.sql`select game from rooms where code = ${ace.code}`
    expect(room.game).toBeNull()
  })
})
