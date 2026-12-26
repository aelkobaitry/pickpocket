import { REVEAL_MS } from '../motion/tokens.ts'
import { prefersReducedMotion } from '../motion/useReducedMotion.ts'
import back from '../assets/cards/back.webp?url'
import { ALL_ART } from './cardArt.ts'

// A card waits this long for its picture before it shows without one, so a slow picture never
// keeps a card from the player who holds it.
export const PICTURE_WAIT_MS = 2_000
// Few at once and at low priority, so the cards on screen get theirs first, as when someone reloads
// the page in the middle of a game.
const AT_ONCE = 4

// Pictures that have loaded on this page. Kept, so the browser doesn't drop them.
const loaded = new Map<string, HTMLImageElement | null>()
// When a card on screen first wanted each picture.
const wanted = new Map<string, number>()

// Fetches every card's picture while people are still joining. Always all of them, the same for
// everyone, so what a browser fetches says nothing about anyone's cards.
export function loadCardPictures(): void {
  const root = document.documentElement
  const showBacks = () => {
    root.dataset.backs = ''
  }
  setTimeout(showBacks, PICTURE_WAIT_MS)
  const rest = [back, ...ALL_ART.filter((src) => src !== back)]
  const next = () => {
    const src = rest.shift()
    if (src === undefined) return
    const img = new Image()
    const done = () => {
      if (src === back) showBacks()
      next()
    }
    img.onload = () => {
      loaded.set(src, img)
      done()
    }
    img.onerror = done
    img.fetchPriority = 'low'
    img.src = src
  }
  for (let i = 0; i < AT_ONCE; i++) next()
}

// Marks a card's picture on the element itself, so the card needn't render again: table.css keeps
// the card out of sight until its picture has loaded, failed or is late.
export function watchPicture(img: HTMLImageElement | null): (() => void) | undefined {
  if (!img) return undefined
  const src = img.getAttribute('src') ?? ''
  if (loaded.has(src)) img.decoding = 'sync'
  if (loaded.has(src) || (img.complete && img.naturalWidth > 0)) {
    img.dataset.loaded = ''
    return undefined
  }
  const since = wanted.get(src) ?? Date.now()
  wanted.set(src, since)
  const late = () => {
    img.dataset.late = ''
  }
  const left = since + PICTURE_WAIT_MS - Date.now()
  if (left <= 0) {
    late()
    return undefined
  }
  const timer = setTimeout(late, left)
  return () => clearTimeout(timer)
}

export function pictureLoaded(img: HTMLImageElement): void {
  const src = img.getAttribute('src') ?? ''
  if (!loaded.has(src)) loaded.set(src, null)
  const waited = !('loaded' in img.dataset) && !('late' in img.dataset)
  img.dataset.loaded = ''
  const card = img.closest('.card')
  // A card in flight, or one kept back for it, has its own say in how it shows.
  if (!waited || !card?.animate || card.closest('.motion-layer, .card-arriving')) return
  if (!prefersReducedMotion()) card.animate({ opacity: [0, 1] }, REVEAL_MS)
}

export function pictureFailed(img: HTMLImageElement): void {
  img.dataset.failed = ''
}
