import type { VersionReply } from './liveRoom.js'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string) {
    super(`${status} ${code}`)
    this.status = status
    this.code = code
  }
}

export interface ApiOptions {
  token(): string | null
  fetchImpl?: typeof fetch
  base?: string
}

export function createApi({
  token,
  fetchImpl = (...args) => fetch(...args),
  base = '',
}: ApiOptions) {
  async function request<T>(path: string, method: 'GET' | 'POST', body?: object): Promise<T> {
    const headers: Record<string, string> = {}
    const current = token()
    if (current) headers.authorization = `Bearer ${current}`
    if (body) headers['content-type'] = 'application/json'
    const response = await fetchImpl(`${base}/api/${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })
    const data = (await response.json().catch(() => null)) as { error?: unknown } | null
    if (!response.ok) {
      throw new ApiError(response.status, typeof data?.error === 'string' ? data.error : 'unknown')
    }
    return data as T
  }

  return {
    request,
    view: <V>() => request<V>('view', 'GET'),
    tick: () => request<VersionReply>('tick', 'POST', {}),
    heartbeat: () =>
      token() ? request<VersionReply>('heartbeat', 'POST', {}) : Promise.resolve(null),
  }
}
