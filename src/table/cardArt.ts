import type { Card } from '../game/index.js'

// Only the URLs go in the bundle; the browser fetches a picture the first time a card shows it.
const FILES = import.meta.glob<string>('../assets/cards/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})

const URLS = new Map(
  Object.entries(FILES).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]),
)

// Every picture there is, the back's too.
export const ALL_ART: readonly string[] = [...URLS.values()]

export interface CardArt {
  src: string
  full: boolean
}

export function artFor(kind: string, art?: Card['art']): CardArt | null {
  const full = art === 'full' ? URLS.get(`${kind}-full`) : undefined
  if (full) return { src: full, full: true }
  const src = URLS.get(kind)
  return src ? { src, full: false } : null
}
