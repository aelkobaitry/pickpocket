// The rule book's arithmetic: its shape and page size for a screen, which blocks go on which page,
// and which pages show. Pure, so the paging rules are unit-tested without a browser.

export type BookShape = 'single' | 'spread'

// A phone held either way reads one page at a time; anything wider opens to a two-page spread.
export function bookShape(width: number, height: number): BookShape {
  return width < 600 || (height <= 500 && width > height) ? 'single' : 'spread'
}

// The leather boards stand this far out round the pages.
export const BOARD_PX = 10

export interface PageSize {
  pw: number
  ph: number
}

// Fits the pages to the room the controls leave (the stage), keeping a book's proportions where
// the room allows and never running past it.
export function pageSize(shape: BookShape, stageW: number, stageH: number): PageSize {
  const w = Math.max(0, stageW - 2 * BOARD_PX)
  const h = Math.max(0, stageH - 2 * BOARD_PX)
  if (shape === 'single') {
    const pw = Math.floor(Math.min(w, 520, h * 1.5))
    return { pw, ph: Math.floor(Math.min(h, pw * 1.6)) }
  }
  const pw = Math.floor(Math.min(w / 2, 460, h / 1.25))
  return { pw, ph: Math.floor(Math.min(h, pw * 1.45)) }
}

export interface Measured {
  top: number
  bottom: number
  // Starts a new page whatever room is left.
  breakBefore: boolean
  // A heading never ends a page when what it heads could follow it.
  keepWithNext: boolean
}

export interface Pages {
  // Block indexes on each page, in order.
  blocks: number[][]
  // Pages whose blocks don't fit even alone; these scroll inside.
  tall: boolean[]
}

export function paginate(items: readonly Measured[], room: number): Pages {
  const blocks: number[][] = []
  let page: number[] = []
  const height = (run: number[], last: number) => items[last].bottom - items[run[0]].top
  for (const [i, item] of items.entries()) {
    if (page.length > 0 && (item.breakBefore || height(page, i) > room + 0.5)) {
      const carried: number[] = []
      if (!item.breakBefore) {
        while (page.length > 1 && items[page[page.length - 1]].keepWithNext) {
          carried.unshift(page.pop()!)
        }
      }
      blocks.push(page)
      page = carried
    }
    page.push(i)
  }
  if (page.length > 0) blocks.push(page)
  const tall = blocks.map((run) => height(run, run[run.length - 1]) > room + 0.5)
  return { blocks, tall }
}

// `at` is the page on the right of a spread (the left one is at - 1; page -1 is the inside of the
// cover), always even; on a phone it is the one page that shows.
export function shownPages(shape: BookShape, at: number): number[] {
  return shape === 'spread' ? [at - 1, at] : [at]
}

export const turnStep = (shape: BookShape) => (shape === 'spread' ? 2 : 1)

// Forward needs a page past the one on the right; a spread's last right page may be blank.
export function canTurn(at: number, total: number, dir: 1 | -1): boolean {
  return dir < 0 ? at > 0 : at + 1 < total
}

// The opening that shows a given page, so the reader keeps their place when pages reflow.
export function openingFor(shape: BookShape, page: number): number {
  if (shape === 'single') return Math.max(0, page)
  return page % 2 === 0 ? page : page + 1
}

export function pageCount(shape: BookShape, at: number, total: number): string {
  const real = shownPages(shape, at).filter((i) => i >= 0 && i < total)
  if (real.length === 2) return `${real[0] + 1}–${real[1] + 1} of ${total}`
  return `${(real[0] ?? 0) + 1} of ${total}`
}
