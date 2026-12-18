import { createHash } from 'node:crypto'

export function newToken(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
}

export function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest()
}

// A header that is present but malformed gives '', which matches no one and so answers unknown-token.
export function bearerToken(header: string | null): string | null {
  if (header === null) return null
  const match = /^Bearer +([A-Za-z0-9_-]+)$/i.exec(header.trim())
  return match ? match[1] : ''
}

export function newSeed(): number[] {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)))
}
