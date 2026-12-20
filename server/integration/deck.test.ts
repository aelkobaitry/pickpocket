import { join as joinPath } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DECK_FILE } from '../deck.js'
import { call, createTestDatabase, DATABASE_URL, joinAs } from './harness.js'
import type { TestDatabase } from './harness.js'

const MIGRATIONS = ['20261219120000_deck_cards.sql', '20261219200000_deprecated_cards.sql'].map(
  (file) => joinPath(import.meta.dirname, '../../supabase/migrations', file),
)
const DEPRECATED = [
  'recycle',
  'rapid-strikes',
  'wildfire',
  'blazing-uppercut',
  'switcheroo',
  'full-combo',
]

describe.skipIf(!DATABASE_URL)('the card pool table against Postgres', () => {
  let db: TestDatabase

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
    await db.sql`drop table if exists deck_cards`
    await migrate()
    vi.restoreAllMocks()
  })

  async function migrate() {
    for (const file of MIGRATIONS) await db.sql.file(file)
  }

  async function start() {
    const players = []
    for (const name of ['Ace', 'Bo', 'Cy']) players.push(await joinAs(db.sql, name))
    return call(db.sql, 'start', players[0].token)
  }

  async function dealtKinds(): Promise<string[]> {
    const [{ game }] = await db.sql`select game from rooms`
    const cards = [...game.seats.flatMap((s: any) => s.hand), ...game.drawPile]
    return cards.map((c: { kind: string }) => c.kind)
  }

  it('is seeded with config/deck.json, the deprecated cards switched off', async () => {
    const rows = await db.sql`select card_id, copies, enabled from deck_cards`
    const file = (DECK_FILE as { cards: Record<string, number> }).cards
    const dealt = rows.map((r) => [r.card_id, r.enabled ? r.copies : 0])
    expect(Object.fromEntries(dealt)).toEqual(file)
    const off = rows.filter((r) => !r.enabled)
    expect(off.map((r) => r.card_id).sort()).toEqual(DEPRECATED.slice().sort())
    expect(off.every((r) => r.copies > 0)).toBe(true)
  })

  it('deals the deprecated cards once they are switched on', async () => {
    expect((await start()).status).toBe(200)
    expect((await dealtKinds()).filter((k) => DEPRECATED.includes(k))).toEqual([])

    await db.sql`update deck_cards set enabled = (card_id = any(${DEPRECATED}))`
    await db.sql`update deck_cards set copies = 4 where card_id = any(${DEPRECATED})`
    await db.reset()
    expect((await start()).status).toBe(200)
    const kinds = await dealtKinds()
    expect(kinds).toHaveLength(24)
    expect(new Set(kinds)).toEqual(new Set(DEPRECATED))
  })

  it('plays a switched-on Full Combo at two players through the action endpoint', async () => {
    await db.sql`update deck_cards set enabled = (card_id in ('full-combo', 'giant-shield'))`
    await db.sql`update deck_cards set copies = 20 where card_id = 'full-combo'`
    const players = []
    for (const name of ['Ace', 'Bo', 'Cy']) players.push(await joinAs(db.sql, name))
    expect((await call(db.sql, 'start', players[0].token)).status).toBe(200)
    const seen = await call(db.sql, 'view', players[0].token)
    const mover = players.find((p) => p.id === seen.body.game.turn.seat)!
    const [first, second] = players.filter((p) => p !== mover).map((p) => p.id)
    const hand = (await call(db.sql, 'view', mover.token)).body.game.hand
    const combo = hand.find((c: { kind: string }) => c.kind === 'full-combo')
    const action = { type: 'play', cardId: combo.id, target: first, secondTarget: second }
    expect((await call(db.sql, 'action', mover.token, { action })).status).toBe(200)
    const after = await call(db.sql, 'view', players[0].token)
    expect(after.body.game.phase).toMatchObject({
      kind: 'window',
      played: { seat: mover.id, target: first, secondTarget: second },
    })
  })

  it('deals from the table', async () => {
    await db.sql`update deck_cards set copies = 0 where card_id <> 'burgle'`
    await db.sql`update deck_cards set copies = 15 where card_id = 'burgle'`
    await db.sql`update deck_cards set copies = 10 where card_id = 'burn'`
    expect((await start()).status).toBe(200)
    const kinds = await dealtKinds()
    expect(kinds).toHaveLength(25)
    expect(new Set(kinds)).toEqual(new Set(['burgle', 'burn']))
  })

  it('leaves out a disabled card', async () => {
    await db.sql`update deck_cards set enabled = false where card_id = 'pickpocket'`
    await db.sql`update deck_cards set copies = 0 where card_id in ('burgle', 'burn', 'city-tax')`
    expect((await start()).status).toBe(200)
    const kinds = await dealtKinds()
    expect(kinds).toHaveLength(33)
    expect(kinds).not.toContain('pickpocket')
    expect(kinds).not.toContain('burgle')
  })

  it('refuses the start with bad-deck naming the row to fix', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await db.sql`insert into deck_cards (card_id, copies) values ('rummage', 3)`
    const reply = await start()
    expect(reply.status).toBe(500)
    expect(reply.body).toMatchObject({ error: 'bad-deck' })
    expect(reply.body.detail).toMatch(/^deck_cards table: "rummage" is not a card id\./)
    expect((await db.sql`select game from rooms`)[0].game).toBeNull()
  })

  it('refuses a table too small to deal', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await db.sql`update deck_cards set enabled = false where card_id <> 'burgle'`
    const reply = await start()
    expect(reply.body).toMatchObject({
      error: 'bad-deck',
      detail: 'deck_cards table: The deck has 4 cards, but dealing 7 to 3 players needs 21.',
    })
  })

  it('falls back to config/deck.json when the table is missing or empty', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await db.sql`drop table deck_cards`
    expect((await start()).status).toBe(200)
    expect(await dealtKinds()).toHaveLength(33)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenLastCalledWith('deck_cards does not exist; using config/deck.json')

    await db.reset()
    await migrate()
    await db.sql`delete from deck_cards`
    expect((await start()).status).toBe(200)
    expect(await dealtKinds()).toHaveLength(33)
    expect(warn).toHaveBeenLastCalledWith('deck_cards is empty; using config/deck.json')
  })

  it("refuses the start when the table is there but can't be read", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await db.sql`alter table deck_cards rename column copies to count`
    const reply = await start()
    expect(reply.status).toBe(500)
    expect(reply.body).toMatchObject({ error: 'bad-deck' })
    expect(reply.body.detail).toMatch(
      /^deck_cards table can't be read: column "copies" does not exist/,
    )
    expect((await db.sql`select game from rooms`)[0].game).toBeNull()
  })
})
