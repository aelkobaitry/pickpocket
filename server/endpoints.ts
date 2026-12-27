import type { Sql } from 'postgres'
import { MAX_ID_LENGTH, parsePlayerAction } from './action.js'
import { checkIn, readOrLock, runLocked } from './cycle.js'
import { readDeck } from './deck.js'
import { ApiError } from './errors.js'
import type { ApiInput, ApiResult } from './http.js'
import { normalizeNickname } from './nickname.js'
import {
  addKitty,
  addPerson,
  backToLobby,
  removeKitty,
  removePerson,
  roomView,
  setPublic,
  startGame,
  takeAction,
} from './room.js'
import { parseRoomCode } from './roomCode.js'
import { createRoom, findRoom, listRooms } from './rooms.js'
import { hashToken, newSeed, newToken } from './token.js'

export async function join(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const { token, joiner } = newcomer(input)
  const code = roomCode(input)
  try {
    const result = await runLocked(sql, { kind: 'joiner', code }, (d) => addPerson(d, joiner))
    return ok({ token, you: { id: joiner.id, status: result.value }, version: result.version })
  } catch (error) {
    throw insertError(error)
  }
}

export async function create(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const { token, joiner } = newcomer(input)
  const { isPublic = true } = input.body
  if (typeof isPublic !== 'boolean') throw new ApiError(400, 'bad-request')
  try {
    const { version } = await createRoom(sql, joiner, isPublic)
    return ok({ token, you: { id: joiner.id, status: 'seated' }, version })
  } catch (error) {
    throw insertError(error)
  }
}

// The public list, or the one room a code names, private or not.
export async function rooms(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const code = input.query.get('code')
  return ok(code === null ? await listRooms(sql) : await findRoom(sql, openCode(code)))
}

export async function leave(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const result = await runLocked(sql, required(input), removePerson)
  return ok({ version: result.version })
}

export async function start(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const seed = newSeed()
  const deck = await readDeck(sql)
  const result = await runLocked(sql, required(input), (d, now) => startGame(d, now, seed, deck))
  return ok({ version: result.version })
}

export async function lobby(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const result = await runLocked(sql, required(input), backToLobby)
  return ok({ version: result.version })
}

export async function kitty(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const { add, remove } = input.body
  if (add === true && remove === undefined) {
    const id = crypto.randomUUID()
    const roll = Math.random()
    const result = await runLocked(sql, required(input), (d) => addKitty(d, id, roll))
    return ok({ version: result.version })
  }
  if (add !== undefined || typeof remove !== 'string' || remove.length > MAX_ID_LENGTH) {
    throw new ApiError(400, 'bad-request')
  }
  const result = await runLocked(sql, required(input), (d) => removeKitty(d, remove))
  return ok({ version: result.version })
}

// What a host does to the room itself, all behind one function: the plan allows only 12.
export async function host(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const { isPublic } = input.body
  if (typeof isPublic !== 'boolean') throw new ApiError(400, 'bad-request')
  const result = await runLocked(sql, required(input), (d) => setPublic(d, isPublic))
  return ok({ version: result.version })
}

export async function view(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const result = await readOrLock(sql, { ...optional(input), hidden: input.hidden })
  return ok(roomView(result.draft, result.version, result.now))
}

export async function heartbeat(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const result = await checkIn(sql, { ...required(input), hidden: input.hidden })
  return ok({ version: result.version })
}

export async function action(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const parsed = parsePlayerAction(input.body.action)
  const result = await runLocked(sql, required(input), (d, now) => takeAction(d, parsed, now))
  if (result.value) throw result.value
  return ok({ version: result.version })
}

export async function tick(sql: Sql, input: ApiInput): Promise<ApiResult> {
  const result = await checkIn(sql, { ...optional(input), hidden: input.hidden })
  return ok({ version: result.version })
}

// Writes never pass on the hidden flag: an action, leave or start is the player at the table.
function required(input: ApiInput) {
  return { kind: 'required', token: input.token } as const
}

function optional(input: ApiInput) {
  return { kind: 'optional', token: input.token } as const
}

function ok(body: unknown): ApiResult {
  return { status: 200, body }
}

function newcomer(input: ApiInput) {
  const nickname = normalizeNickname(input.body.nickname)
  if (nickname === null) throw new ApiError(400, 'bad-nickname')
  const token = newToken()
  const joiner = { id: crypto.randomUUID(), nickname, tokenHash: hashToken(token) }
  return { token, joiner }
}

// Null without one: a page from before rooms had codes joins the main room.
function roomCode(input: ApiInput): string | null {
  if (input.body.code === undefined) return null
  return openCode(input.body.code)
}

function openCode(raw: unknown): string {
  const code = parseRoomCode(raw)
  if (code === null) throw new ApiError(404, 'room-not-open')
  return code
}

function insertError(error: unknown): unknown {
  const { code, constraint_name } = (error ?? {}) as { code?: string; constraint_name?: string }
  if (code === '23514' && constraint_name === 'people_nickname_length') {
    return new ApiError(400, 'bad-nickname')
  }
  if (code === '23505' && constraint_name === 'people_nickname_unique') {
    return new ApiError(409, 'nickname-taken')
  }
  return error
}
