import postgres from 'postgres'
import type { Options, Sql } from 'postgres'

// postgres.js sends any other URL parameter (such as Supabase's supa=...) as a startup parameter.
const KEPT_PARAMS = new Set([
  'sslmode',
  'sslrootcert',
  'sslcert',
  'sslkey',
  'target_session_attrs',
  'channel_binding',
])

export function connectionUrl(raw: string): string {
  const url = new URL(raw)
  for (const key of [...url.searchParams.keys()]) {
    if (!KEPT_PARAMS.has(key)) url.searchParams.delete(key)
  }
  return url.toString()
}

export function createSql(url: string, options: Options<{}> = {}): Sql {
  return postgres(connectionUrl(url), {
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
    ...options,
  })
}

let client: Sql | undefined

export function getSql(): Sql {
  if (!client) {
    const url = process.env.POSTGRES_URL
    if (!url) throw new Error('POSTGRES_URL is not set')
    client = createSql(url)
  }
  return client
}
