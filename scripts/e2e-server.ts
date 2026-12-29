import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { registerHooks } from 'node:module'
import type { AddressInfo } from 'node:net'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Node strips types but doesn't map the .js specifiers that api/ and server/ use onto their .ts files.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && specifier.endsWith('.js') && context.parentURL) {
      const ts = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL)
      if (ts.protocol === 'file:' && existsSync(fileURLToPath(ts))) {
        return nextResolve(ts.href, context)
      }
    }
    return nextResolve(specifier, context)
  },
})

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
// Kept apart from dist, which is what the live site gets.
const previews = join(root, 'dist-previews')

if (!existsSync(join(dist, 'index.html'))) {
  console.error('dist/index.html is missing: run npm run build first')
  process.exit(1)
}
if (!existsSync(join(previews, 'index.html'))) {
  console.error('dist-previews/index.html is missing: run npm run build:previews first')
  process.exit(1)
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL must point at a Postgres the tests can create databases on')
  process.exit(1)
}

// Never reach a real Supabase project from a test run.
for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
  delete process.env[key]
}

const { createTestDatabase, DATABASE_URL } = await import('../server/integration/harness.js')
const database = await createTestDatabase()
const url = new URL(DATABASE_URL!)
url.pathname = `/${database.name}`
process.env.POSTGRES_URL = url.toString()

// Test-only: the game's clock stands still, so no window, pick or turn runs out while a slow run is
// still looking at it. A test that wants one to run out says so (POST /__e2e/pass).
const { clock } = await import('../server/cycle.js')
let gameNow = Date.now()
clock.now = () => gameNow

type Handler = { fetch(request: Request): Promise<Response> }
const handlers = new Map<string, Promise<Handler>>()

function apiHandler(name: string): Promise<Handler> | null {
  if (!/^[a-z]+$/.test(name)) return null
  const file = join(root, 'api', `${name}.ts`)
  if (!existsSync(file)) return null
  if (!handlers.has(name)) {
    handlers.set(
      name,
      import(pathToFileURL(file).href).then((module: { default: Handler }) => module.default),
    )
  }
  return handlers.get(name)!
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

function sendFile(response: ServerResponse, file: string): void {
  response.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  })
  response.end(readFileSync(file))
}

function serveStatic(folder: string, pathname: string, response: ServerResponse): void {
  const file = resolve(folder, `.${decodeURIComponent(pathname)}`)
  if (file.startsWith(folder + sep) && existsSync(file) && statSync(file).isFile()) {
    sendFile(response, file)
  } else {
    sendFile(response, join(folder, 'index.html'))
  }
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

async function serveApi(
  handler: Handler,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const headers = new Headers()
  for (const [key, value] of Object.entries(request.headers)) {
    if (typeof value === 'string') headers.set(key, value)
  }
  const method = request.method ?? 'GET'
  const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(request)
  const reply = await handler.fetch(
    new Request(`http://${request.headers.host}${request.url}`, { method, headers, body }),
  )
  response.writeHead(reply.status, Object.fromEntries(reply.headers))
  response.end(Buffer.from(await reply.arrayBuffer()))
}

// Printed so that a replayed seed can be shown to give the same game, move for move. Person ids are
// random and times count from when the server started, so neither goes in.
function fingerprint(game: GameState): string {
  const moves = game.log.map((entry) => ({ ...entry, at: undefined }))
  const text = game.seats.reduce(
    (json, seat, i) => json.replaceAll(seat.id, `seat ${i}`),
    JSON.stringify([moves, game.seats, game.drawPile, game.discard]),
  )
  const hash = createHash('sha256').update(text).digest('hex').slice(0, 12)
  return `game ${hash}, ${(game.logStart ?? 0) + moves.length} log entries`
}

// Test-only: closes every room so each spec file starts from the same state. It never exists in api/.
async function resetRooms(response: ServerResponse): Promise<void> {
  database.resetChance()
  await database.sql.begin(async (sql) => {
    const rooms = await sql`select game from rooms order by created_at, id for update`
    for (const { game } of rooms) if (game) console.log(fingerprint(game as GameState))
    await sql`delete from rooms`
  })
  response.writeHead(204, { 'cache-control': 'no-store' }).end()
}

const { CARD_DEFS } = await import('../src/game/index.js')
type GameState = import('../src/game/index.js').GameState

interface Rig {
  give?: { nickname: string; effect: string }[]
  deal?: { nickname: string; effects: string[] }[]
  emptyDraw?: boolean
  windowMs?: number
  kittyMs?: number
}

// Every spec but the one with two rooms has one game at a time.
async function theGame(sql: Pick<typeof database.sql, 'unsafe'>, lock = '') {
  const rooms = await sql.unsafe<{ id: string; game: GameState; version: string }[]>(
    `select id, game, version from rooms where game is not null ${lock}`,
  )
  if (rooms.length > 1) throw new Error(`${rooms.length} rooms have a game`)
  return rooms.at(0)
}

// Test-only: a test that needs someone to hold a certain card changes one card's kind in that seat's
// hand. The lengths only set how long a browser counts down for. deal and emptyDraw shrink hands
// and the draw pile so a game can be played to its end; the cards taken go to the discard pile.
// A card with an optional extra play would hold the turn open for its End turn.
function kindFor(effect: string): string | undefined {
  const fits = CARD_DEFS.filter((def) => def.effect.type === effect)
  return (fits.find((def) => !def.mayPlay) ?? fits[0])?.kind
}

async function rigGame(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const rig = JSON.parse((await readBody(request)).toString('utf8') || '{}') as Rig
  const refused = await database.sql.begin(async (sql) => {
    const room = await theGame(sql, 'for update')
    const game = room?.game
    if (!game || game.phase.kind === 'over') return 'no game running'
    const changed = new Set<string>()
    for (const { nickname, effect } of rig.give ?? []) {
      const kind = kindFor(effect)
      const [person] =
        await sql`select id from people where room_id = ${room.id} and nickname = ${nickname}`
      const seat = person && game.seats.find((s) => s.id === person.id)
      if (!kind || !seat || seat.out) return `can't give ${effect} to ${nickname}`
      if (seat.hand.some((card) => card.kind === kind)) continue
      const card = seat.hand.findLast((c) => !changed.has(c.id))
      if (!card) return `no card left to change in ${nickname}'s hand`
      card.kind = kind
      delete card.art
      changed.add(card.id)
    }
    for (const { nickname, effects } of rig.deal ?? []) {
      const kinds = effects.map(kindFor)
      const [person] =
        await sql`select id from people where room_id = ${room.id} and nickname = ${nickname}`
      const seat = person && game.seats.find((s) => s.id === person.id)
      if (!seat || seat.out || kinds.some((kind) => !kind)) return `can't deal to ${nickname}`
      if (kinds.length === 0 || kinds.length > seat.hand.length) {
        return `${nickname} holds ${seat.hand.length} cards`
      }
      game.discard = [...game.discard, ...seat.hand.slice(kinds.length)]
      seat.hand = seat.hand
        .slice(0, kinds.length)
        .map(({ art: _art, ...card }, i) => ({ ...card, kind: kinds[i]! }))
    }
    if (rig.emptyDraw) {
      game.discard = [...game.discard, ...game.drawPile]
      game.drawPile = []
    }
    if (rig.windowMs !== undefined) game.config.windowMs = rig.windowMs
    if (rig.kittyMs !== undefined) game.config.kittyMs = rig.kittyMs
    await sql`update rooms set game = ${sql.json(game as unknown as Parameters<typeof sql.json>[0])}, version = version + 1 where id = ${room.id}`
    return null
  })
  if (refused) return void response.writeHead(409, { 'content-type': 'text/plain' }).end(refused)
  response.writeHead(204, { 'cache-control': 'no-store' }).end()
}

// Test-only: the next browser to ask the server settles what ran out. 'kitties' never runs past a
// person's own turn or pick.
async function passTime(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const { phase: wanted } = JSON.parse((await readBody(request)).toString('utf8')) as {
    phase: 'window' | 'choice' | 'kitties'
  }
  const room = await theGame(database.sql)
  const headers = { 'cache-control': 'no-store', 'x-room-version': String(room?.version) }
  const refuse = (why: string) =>
    void response.writeHead(409, { ...headers, 'content-type': 'text/plain' }).end(why)
  const phase = room?.game.phase
  if (!phase || phase.kind === 'over') return refuse('no game running')
  let due = phase.deadline
  if (wanted === 'kitties') {
    if (phase.kittyAt === undefined && phase.kind !== 'window') return refuse('a person is asked')
    due = phase.kittyAt ?? phase.deadline
  } else if (phase.kind !== wanted) return refuse(`in a ${phase.kind} phase`)
  gameNow = Math.max(gameNow, due)
  response.writeHead(204, headers).end()
}

async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  if (pathname === '/__e2e/reset' && request.method === 'POST') return resetRooms(response)
  if (pathname === '/__e2e/rig' && request.method === 'POST') return rigGame(request, response)
  if (pathname === '/__e2e/pass' && request.method === 'POST') return passTime(request, response)
  const api = pathname.match(/^\/api\/([^/]+)$/)
  if (pathname.startsWith('/previews/')) {
    return serveStatic(previews, pathname.slice('/previews'.length), response)
  }
  if (!api) return serveStatic(dist, pathname, response)
  const handler = apiHandler(api[1])
  if (!handler) return void response.writeHead(404).end()
  // Browsers tell one pick from the next by its deadline, so two must never open at the same moment.
  if (api[1] === 'action') gameNow += 1
  await serveApi(await handler, request, response)
}

const server = createServer((request, response) => {
  route(request, response).catch((error: unknown) => {
    console.error(error)
    if (!response.headersSent) response.writeHead(500)
    response.end()
  })
})

server.on('error', (error) => {
  console.error(error)
  void shutdown().finally(() => process.exit(1))
})

// Any free port: each of the tests' workers has a server and a database of its own (e2e/support.ts).
server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as AddressInfo
  console.log(
    `e2e server on http://127.0.0.1:${port}, database ${database.name}, seed ${process.env.TEST_SEED ?? 1}`,
  )
  process.send?.({ port })
})

let closing = false
async function shutdown(): Promise<void> {
  if (closing) return
  closing = true
  server.close()
  const { getSql } = await import('../server/db.js')
  await getSql()
    .end({ timeout: 1 })
    .catch(() => {})
  await database.drop().catch((error: unknown) => console.error(error))
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
// The worker is gone, however it went.
process.on('disconnect', () => void shutdown())
