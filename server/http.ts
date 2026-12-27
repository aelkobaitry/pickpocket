import { HIDDEN_HEADER } from '../src/live/protocol.js'
import { ApiError } from './errors.js'
import { bearerToken } from './token.js'

export interface ApiInput {
  token: string | null
  body: Record<string, unknown>
  query: URLSearchParams
  hidden: boolean
}

export interface ApiResult {
  status: number
  body: unknown
}

export type Endpoint = (input: ApiInput) => Promise<ApiResult>

export async function serve(
  request: Request,
  method: 'GET' | 'POST',
  endpoint: Endpoint,
): Promise<Response> {
  if (request.method !== method) {
    return json(405, { error: 'method-not-allowed' }, { allow: method })
  }
  try {
    const token = bearerToken(request.headers.get('authorization'))
    const body = method === 'POST' ? await readBody(request) : {}
    const hidden = request.headers.get(HIDDEN_HEADER) === '1'
    const query = new URL(request.url).searchParams
    const result = await endpoint({ token, body, query, hidden })
    return json(result.status, result.body)
  } catch (error) {
    if (error instanceof ApiError) {
      const body = {
        ...error.extra,
        error: error.code,
        ...(error.detail ? { detail: error.detail } : {}),
      }
      return json(error.status, body)
    }
    console.error(error)
    return json(500, { error: 'server-error' })
  }
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text()
  if (text.trim() === '') return {}
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new ApiError(400, 'bad-request')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ApiError(400, 'bad-request')
  }
  return body as Record<string, unknown>
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  })
}
