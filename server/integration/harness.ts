import { readdirSync } from 'node:fs'
import { join as joinPath } from 'node:path'
import type { Sql } from 'postgres'
import { createSql } from '../db.js'
import * as endpoints from '../endpoints.js'
import { HIDDEN_HEADER } from '../../src/live/protocol.js'
import { serve } from '../http.js'
import { fixChance } from './chance.js'

export const DATABASE_URL = process.env.DATABASE_URL

export interface TestDatabase {
  sql: Sql
  admin: Sql
  name: string
  reset(): Promise<void>
  resetChance(): void
  drop(): Promise<void>
}

// Each test file gets its own database, so files can run in parallel.
// Up to a certain migration, a test can stand on the schema an earlier release left.
export async function createTestDatabase(before?: string): Promise<TestDatabase> {
  const admin = createSql(DATABASE_URL!, { max: 2 })
  const name = `pickpocket_test_${crypto.randomUUID().replaceAll('-', '')}`
  await admin.unsafe(`create database ${name}`)
  for (const role of ['anon', 'authenticated', 'service_role']) {
    await admin.unsafe(`do $$ begin create role ${role} nologin;
      exception when duplicate_object or unique_violation then null; end $$`)
  }
  const url = new URL(DATABASE_URL!)
  url.pathname = `/${name}`
  const sql = createSql(url.toString(), { max: 20 })
  const dir = joinPath(import.meta.dirname, '../../supabase/migrations')
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql') && (before === undefined || f < before))
    .sort()) {
    await sql.file(joinPath(dir, file))
  }
  const resetChance = fixChance()
  return {
    sql,
    admin,
    name,
    resetChance,
    async reset() {
      resetChance()
      await sql`delete from rooms`
    },
    async drop() {
      await sql.end()
      await admin.unsafe(`drop database ${name} with (force)`)
      await admin.end()
    },
  }
}

export interface Reply {
  status: number
  body: any
}

type Name =
  | 'join'
  | 'create'
  | 'rooms'
  | 'leave'
  | 'start'
  | 'kitty'
  | 'host'
  | 'view'
  | 'heartbeat'
  | 'action'
  | 'tick'
  | 'chat'
  | 'say'

export async function call(
  sql: Sql,
  name: Name,
  token: string | null = null,
  body: object = {},
  hidden = false,
): Promise<Reply> {
  const method = ['view', 'rooms', 'chat'].includes(name) ? 'GET' : 'POST'
  const headers: Record<string, string> = token === null ? {} : { authorization: `Bearer ${token}` }
  if (hidden) headers[HIDDEN_HEADER] = '1'
  // A GET has no body, so what it is given goes in the address.
  const query = method === 'GET' ? `?${new URLSearchParams(body as Record<string, string>)}` : ''
  const request = new Request(`https://pickpocket.test/api/${name}${query}`, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  })
  const response = await serve(request, method, (input) => endpoints[name](sql, input))
  return { status: response.status, body: await response.json() }
}

export async function createAs(
  sql: Sql,
  nickname: string,
): Promise<{ token: string; id: string; code: string }> {
  const reply = await call(sql, 'create', null, { nickname })
  if (reply.status !== 200) throw new Error(`create by ${nickname}: ${JSON.stringify(reply.body)}`)
  const { token, you } = reply.body
  return { token, id: you.id, code: (await call(sql, 'view', token)).body.room.code }
}

// Without a code, into the test's one room, which the first to join makes.
export async function joinAs(
  sql: Sql,
  nickname: string,
  code?: string,
): Promise<{ token: string; id: string }> {
  if (code === undefined) {
    const rooms = await sql`select code from rooms`
    if (rooms.length > 1) throw new Error(`${rooms.length} rooms: say which one ${nickname} joins`)
    if (rooms.length === 0) return createAs(sql, nickname)
    code = rooms[0].code as string
  }
  const reply = await call(sql, 'join', null, { nickname, code })
  if (reply.status !== 200) throw new Error(`join ${nickname}: ${JSON.stringify(reply.body)}`)
  return { token: reply.body.token, id: reply.body.you.id }
}

export async function waitForLockWait(admin: Sql, database: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const [row] = await admin`
      select count(*)::int as waiting from pg_stat_activity
      where datname = ${database} and wait_event_type = 'Lock'`
    if (row.waiting > 0) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('No connection ever waited on a lock')
}
