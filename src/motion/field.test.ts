import { cornersOf } from './dome'
import type { Pt, Rect } from './dome'
import { HAND, SEAT, drawField, fieldOver } from './field'
import type { Field } from './field'

// A fan of cards turned to `face` degrees, spread the way a seat fans its backs.
function fan(count: number, face: number, { w = 38, step = 14, spread = 40 } = {}): Rect[] {
  const turn = (face * Math.PI) / 180
  return Array.from({ length: count }, (_, i) => {
    const off = count === 1 ? 0 : i / (count - 1) - 0.5
    const x = off * step * (count - 1)
    const y = 14 * (2 * off) ** 2
    return {
      x: 500 + x * Math.cos(turn) - y * Math.sin(turn),
      y: 400 + x * Math.sin(turn) + y * Math.cos(turn),
      w,
      h: w * 1.4,
      rot: face + off * spread,
    }
  })
}

function outline(field: Field): Pt[] {
  return [...field.inside.matchAll(/[ML](\S+) (\S+?)(?=[LZ])/g)].map(([, x, y]) => [
    Number(x) + field.box.x,
    Number(y) + field.box.y,
  ])
}

function holds(shape: Pt[], [x, y]: Pt): boolean {
  let inside = false
  shape.forEach(([x1, y1], i) => {
    const [x2, y2] = shape[(i + 1) % shape.length]
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside
  })
  return inside
}

const FACES = [0, 45, 90, 135, 180, -120, -90, -60]

test.each(FACES)('the field of a seat turned %i degrees takes in every card', (face) => {
  for (const count of [1, 2, 3, 7, 12, 30]) {
    const cards = fan(count, face)
    const shape = outline(drawField(cards, face, SEAT, 1))
    const out = cards.flatMap(cornersOf).filter((corner) => !holds(shape, corner))
    expect(out, `${count} cards`).toEqual([])
  }
})

test.each(FACES)('the front of a seat turned %i degrees is on the side its cards face', (face) => {
  const field = drawField(fan(5, face), face, SEAT, 1)
  const turn = (face * Math.PI) / 180
  const front = [field.front[0] - field.foot[0], field.front[1] - field.foot[1]]
  const length = Math.hypot(...front)
  expect(front[0] / length).toBeCloseTo(Math.sin(turn), 1)
  expect(front[1] / length).toBeCloseTo(-Math.cos(turn), 1)
})

test('the mirrors shrink back from the front, evenly on both sides', () => {
  const { mirrors, front } = drawField(fan(7, 0), 0, SEAT, 1)
  const outer = mirrors.slice(0, Math.ceil(mirrors.length / 2))
  const middle = (outer.length - 1) / 2
  expect(Math.abs(outer[middle].x - front[0])).toBeLessThan(1)
  for (let i = 1; i <= middle; i++) {
    expect(outer[middle - i].fade).toBeCloseTo(outer[middle + i].fade, 1)
    expect(outer[middle + i].fade).toBeLessThan(outer[middle + i - 1].fade)
  }
  expect(mirrors.every((m) => m.back >= 0 && m.back <= 1)).toBe(true)
})

// A flat hand as wide as a phone, the hardest shape to stay round.
test('a wide hand still gets a curved front', () => {
  const cards = fan(7, 0, { w: 74, step: 46, spread: 0 }).map((card) => ({ ...card, y: 400 }))
  const field = drawField(cards, 0, { ...HAND, beside: 8, ahead: 26 }, 1)
  const shape = outline(field)
  const heightAt = (x: number) =>
    shape.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a))[1]
  const middle = heightAt(500)
  const quarter = heightAt(500 - field.box.w * 0.25)
  const eighth = heightAt(500 - field.box.w * 0.4)
  expect(quarter - middle).toBeGreaterThan(3)
  expect(eighth - quarter).toBeGreaterThan(3)
})

// jsdom has no layout, so every element says where it is.
function place(html: string) {
  document.body.innerHTML = html
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [x, y, width, height] = (this.getAttribute('data-box') ?? '0 0 0 0')
      .split(' ')
      .map(Number)
    return DOMRect.fromRect({ x, y, width, height })
  })
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const hand = (cards: string, more = '') =>
  `<div class="table-status" data-box="60 540 240 40"></div>
   <div class="your-place" data-box="0 600 360 140">
     <div class="player-hand" data-box="0 610 360 110"><div class="hand">${cards}</div></div>
   </div>${more}`
const card = (x: number) => `<div class="card" data-box="${x} 610 74 104"></div>`

test('your field stays on the screen and off what stands over your hand', () => {
  vi.stubGlobal('innerWidth', 360)
  place(hand([14, 100, 180, 272].map(card).join('')))
  const { box } = fieldOver(document, 'you', 'you')!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.w).toBeLessThanOrEqual(360)
  expect(box.y).toBeGreaterThan(580)
  expect(box.y).toBeLessThan(610)
})

test('cards scrolled out of your hand are left out of your field', () => {
  vi.stubGlobal('innerWidth', 360)
  place(hand([-300, -200, -40, 46, 132, 218, 304, 390, 500].map(card).join('')))
  const { box } = fieldOver(document, 'you', 'you')!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.w).toBeLessThanOrEqual(360)
})

test('a name over two marks that overlap leaves one hole, not a filled crossing', () => {
  const words = [DOMRect.fromRect({ x: 480, y: 340, width: 40, height: 16 })]
  words.push(DOMRect.fromRect({ x: 515, y: 338, width: 20, height: 20 }))
  words.push(DOMRect.fromRect({ x: 400, y: 460, width: 20, height: 20 }))
  const field = drawField(fan(5, 0), 0, SEAT, 1, words)
  expect(field.words).toHaveLength(2)
  expect(field.clear.match(/z/g)).toHaveLength(3)
})

test('a seat with no cards on show gets no field', () => {
  place(
    '<div class="seat" data-seat-id="b" data-box="10 10 90 90"><div class="fan-cards"></div></div>',
  )
  expect(fieldOver(document, 'b', 'you')).toBeNull()
  expect(fieldOver(document, 'gone', 'you')).toBeNull()
})
