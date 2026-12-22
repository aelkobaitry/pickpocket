import {
  bookShape,
  canTurn,
  openingFor,
  pageCount,
  pageSize,
  paginate,
  shownPages,
} from './bookLayout'
import type { Measured } from './bookLayout'

// Blocks of the given heights, stacked with a 10px gap.
function stack(heights: number[], flags: Partial<Measured>[] = []): Measured[] {
  let y = 0
  return heights.map((h, i) => {
    const item = { top: y, bottom: y + h, breakBefore: false, keepWithNext: false, ...flags[i] }
    y += h + 10
    return item
  })
}

test('a phone either way up reads one page; anything wider opens to a spread', () => {
  expect(bookShape(360, 740)).toBe('single')
  expect(bookShape(390, 844)).toBe('single')
  expect(bookShape(844, 390)).toBe('single')
  expect(bookShape(900, 700)).toBe('spread')
  expect(bookShape(1920, 1080)).toBe('spread')
})

test('pages fit the stage inside the boards', () => {
  for (const [shape, w, h] of [
    ['single', 344, 600],
    ['single', 680, 346],
    ['spread', 884, 578],
    ['spread', 1904, 958],
  ] as const) {
    const { pw, ph } = pageSize(shape, w, h)
    expect(pw * (shape === 'spread' ? 2 : 1) + 20).toBeLessThanOrEqual(w)
    expect(ph + 20).toBeLessThanOrEqual(h)
    expect(pw).toBeGreaterThan(200)
  }
})

test('blocks fill a page until the next would run past it', () => {
  expect(paginate(stack([40, 40, 40, 40]), 100).blocks).toEqual([
    [0, 1],
    [2, 3],
  ])
  expect(paginate(stack([40, 40, 40, 40]), 100).tall).toEqual([false, false])
})

test('a section starts a page, and a heading is never left at a page foot', () => {
  const flags = [{}, { breakBefore: true }, {}, { keepWithNext: true }, {}]
  expect(paginate(stack([20, 20, 20, 20, 60], flags), 100).blocks).toEqual([[0], [1, 2], [3, 4]])
})

test('a block taller than a page gets a page to itself, marked to scroll', () => {
  const pages = paginate(stack([30, 150, 30]), 100)
  expect(pages.blocks).toEqual([[0], [1], [2]])
  expect(pages.tall).toEqual([false, true, false])
})

test('a spread shows the page before on its left, the inside of the cover first', () => {
  expect(shownPages('spread', 0)).toEqual([-1, 0])
  expect(shownPages('spread', 4)).toEqual([3, 4])
  expect(shownPages('single', 4)).toEqual([4])
  expect(pageCount('spread', 0, 12)).toBe('1 of 12')
  expect(pageCount('spread', 2, 12)).toBe('2–3 of 12')
  expect(pageCount('spread', 12, 12)).toBe('12 of 12')
  expect(pageCount('single', 4, 12)).toBe('5 of 12')
})

test('turning stops at both ends, and a reflow opens where the reader was', () => {
  expect(canTurn(0, 12, -1)).toBe(false)
  expect(canTurn(10, 12, 1)).toBe(true)
  expect(canTurn(12, 12, 1)).toBe(false)
  expect(canTurn(11, 12, 1)).toBe(false)
  expect(openingFor('spread', 3)).toBe(4)
  expect(openingFor('spread', 4)).toBe(4)
  expect(openingFor('single', 3)).toBe(3)
})
