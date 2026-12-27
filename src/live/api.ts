import { HIDDEN_HEADER } from './protocol.js'
import type { ClientAction, JoinReply, RoomSummary, RoomsReply, VersionReply } from './protocol.js'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  // Says what to fix; only some codes carry one.
  readonly detail?: string

  constructor(status: number, code: string, detail?: string) {
    super(`${status} ${code}`)
    this.status = status
    this.code = code
    if (detail !== undefined) this.detail = detail
  }
}

export interface ApiOptions {
  token(): string | null
  // Called with the token a join returns, and with null on leave.
  setToken?(token: string | null): void
  // Called with the token a request sent once the server no longer knows it.
  clearToken?(expected: string): void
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
    } | null
    if (!response.ok) {
      const code = typeof data?.error === 'string' ? data.error : 'unknown'
      if (response.status === 401 && code === 'unknown-token' && sent) clearToken(sent)
      const detail = typeof data?.detail === 'string' ? data.detail : undefined
      throw new ApiError(response.status, code, detail)
    }
    return data as T
  }

  async function write<T extends VersionReply>(path: string, body: object): Promise<T> {
    const reply = await request<T>(path, 'POST', body)
    onVersion(reply.version)
    return reply
  }

  // Both answer with the token of a new person in a room.
  async function enter(path: 'create' | 'join', body: object): Promise<JoinReply> {
    const reply = await request<JoinReply>(path, 'POST', body)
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
    join: (nickname: string, code?: string) => enter('join', { nickname, code }),
    // The room a code names, private or not.
    room: (code: string) =>
      request<RoomSummary>(`rooms?code=${encodeURIComponent(code)}`, 'GET', undefined, null),
    // In before out: refused by the new room, the person keeps the seat they have.
    async move(nickname: string, code: string) {
      const old = token()
      const reply = await enter('join', { nickname, code })
      // The seat left behind frees itself 2 minutes later if this never arrives.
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
    backToLobby: () => write<VersionReply>('lobby', {}),
    addKitty: () => write<VersionReply>('kitty', { add: true }),
    removeKitty: (id: string) => write<VersionReply>('kitty', { remove: id }),
    setPublic: (isPublic: boolean) => write<VersionReply>('host', { isPublic }),
    action: (action: ClientAction) => write<VersionReply>('action', { action }),
  }
}
