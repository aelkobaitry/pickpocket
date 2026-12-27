import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'

const root = resolve(import.meta.dirname, '..')
const { headers, rewrites } = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as {
  rewrites: { source: string; destination: string }[]
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

test('browsers keep built files for good, and nothing else, so a release still reaches everyone', () => {
  expect(headers).toEqual([
    {
      source: '/assets/(.*)',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    },
  ])
  // Vite puts a hash of the contents in the name of all it writes there. A file copied in from
  // public/ would keep its name when it changed, and browsers would keep the old one.
  expect(existsSync(join(root, 'public/assets'))).toBe(false)
})

test('a room’s link opens the game, and nothing else is answered with its page', () => {
  expect(rewrites).toEqual([{ source: '/r/:code', destination: '/index.html' }])
})
