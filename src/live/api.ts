import { HIDDEN_HEADER } from './protocol.js'
import type {
  ChatReply,
  ClientAction,
  JoinReply,
  RemovedFrom,
  RoomSummary,
  RoomsReply,
  SayReply,
  VersionReply,
} from './protocol.js'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  // Says what to fix; only some codes carry one.
  readonly detail?: string
  // How many ms until it is worth trying again, where the server knows.
  readonly wait?: number

  constructor(status: number, code: string, detail?: string, wait?: number) {
    super(`${status} ${code}`)
    this.status = status
    this.code = code
    if (detail !== undefined) this.detail = detail
    if (wait !== undefined) this.wait = wait
  }
}

export interface ApiOptions {
  token(): string | null
  // Called with the token a join returns, and with null on leave.
  setToken?(token: string | null): void
  // Called with the token a request sent once the server no longer knows it.
  clearToken?(expected: string): void
  // Called with the token a request sent once a host has removed its person.
  onRemoved?(sent: string, room: RemovedFrom): void
  // The tokens this browser had in rooms it was removed from, for the server to hold a join to.
  removed?(): string[]
  // Every write reply's version, so the live room can refetch the view.
  onVersion?(version: number): void
  // Read on every request; the server then keeps the seat without marking it back.
  hidden?(): boolean
  fetchImpl?: typeof fetch
  base?: string
}

export function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState !== 'visible'
}

export type Api = ReturnType<typeof createApi>

export function createApi({
  token,
  setToken = () => {},
  clearToken = (expected) => {
    if (token() === expected) setToken(null)
  },
  onRemoved = (sent) => clearToken(sent),
  removed = () => [],
  onVersion = () => {},
  hidden = pageHidden,
  fetchImpl = (...args) => fetch(...args),
  base = '',
}: ApiOptions) {
  async function request<T>(
    path: string,
    method: 'GET' | 'POST',
    body?: object,
    sent: string | null = token(),
  ): Promise<T> {
    const headers: Record<string, string> = {}
    if (sent) headers.authorization = `Bearer ${sent}`
    if (body) headers['content-type'] = 'application/json'
    if (hidden()) headers[HIDDEN_HEADER] = '1'
    const response = await fetchImpl(`${base}/api/${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })
    const data = (await response.json().catch(() => null)) as {
      error?: unknown
      detail?: unknown
      wait?: unknown
      room?: RemovedFrom
    } | null
    if (!response.ok) {
      const code = typeof data?.error === 'string' ? data.error : 'unknown'
      if (response.status === 401 && code === 'unknown-token' && sent) clearToken(sent)
      if (code === 'removed' && sent && data?.room) onRemoved(sent, data.room)
      const detail = typeof data?.detail === 'string' ? data.detail : undefined
      const wait = typeof data?.wait === 'number' ? data.wait : undefined
      throw new ApiError(response.status, code, detail, wait)
    }
    return data as T
  }

  async function write<T extends VersionReply>(path: string, body: object): Promise<T> {
    const reply = await request<T>(path, 'POST', body)
    onVersion(reply.version)
    return reply
  }

  function joinBody(nickname: string, code: string): object {
    const tokens = removed()
    return tokens.length > 0 ? { nickname, code, removed: tokens } : { nickname, code }
  }

  // Both answer with the token of a new person in a room.
  async function enter(path: 'create' | 'join', body: object): Promise<JoinReply> {
    // Who joins or creates is someone new, whatever token is still here.
    const reply = await request<JoinReply>(path, 'POST', body, null)
    setToken(reply.token)
    onVersion(reply.version)
    return reply
  }

  return {
    request,
    view: <V>() => request<V>('view', 'GET'),
    tick: () => request<VersionReply>('tick', 'POST', {}),
    heartbeat: () =>
      token() ? request<VersionReply>('heartbeat', 'POST', {}) : Promise.resolve(null),
    rooms: () => request<RoomsReply>('rooms', 'GET'),
    create: (nickname: string, isPublic = true) => enter('create', { nickname, isPublic }),
    join: (nickname: string, code: string) => enter('join', joinBody(nickname, code)),
    // The room a code names, private or not.
    room: (code: string) =>
      request<RoomSummary>(`rooms?code=${encodeURIComponent(code)}`, 'GET', undefined, null),
    // In before out: refused by the new room, the person keeps the seat they have.
    async move(nickname: string, code: string) {
      const old = token()
      const reply = await enter('join', joinBody(nickname, code))
      // The seat left behind frees itself after a while if this never arrives.
      if (old) await request<VersionReply>('leave', 'POST', {}, old).catch(() => {})
      return reply
    },
    async leave() {
      const sent = token()
      const reply = await write<VersionReply>('leave', {})
      if (sent) clearToken(sent)
      return reply
    },
    start: () => write<VersionReply>('start', {}),
    backToLobby: () => write<VersionReply>('host', { lobby: true }),
    addKitty: () => write<VersionReply>('kitty', { add: true }),
    removeKitty: (id: string) => write<VersionReply>('kitty', { remove: id }),
    setPublic: (isPublic: boolean) => write<VersionReply>('host', { isPublic }),
    removePerson: (id: string) => write<VersionReply>('host', { remove: id }),
    // What was said after a message, by its number.
    chat: (after: number) => request<ChatReply>(`chat?after=${after}`, 'GET'),
    say: (text: string) => request<SayReply>('chat', 'POST', { text }),
    action: (action: ClientAction) => write<VersionReply>('action', { action }),
  }
}
