import { lostPlaces } from './places.ts'

const at = (width: number, height: number) => {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
}
afterEach(() => vi.unstubAllGlobals())

const played = (w: number) => ({ x: 195, y: 330, w, h: w * 1.4, rot: 0 })

test.each([
  ['a phone', 390, 844, 168],
  ['a phone on its side', 844, 390, 111],
  ['a computer', 1280, 800, 210],
])('cards taken from you stop side by side on %s, apart and on the screen', (_, w, h, card) => {
  at(w, h)
  for (let n = 1; n <= 12; n++) {
    const places = lostPlaces(played(card), n)
    expect(places).toHaveLength(n)
    for (const [i, a] of places.entries()) {
      expect(a.x - a.w / 2).toBeGreaterThanOrEqual(0)
      expect(a.x + a.w / 2).toBeLessThanOrEqual(w)
      expect(a.y - a.h / 2).toBeGreaterThanOrEqual(0)
      expect(a.y + a.h / 2).toBeLessThanOrEqual(h)
      for (const b of places.slice(i + 1)) {
        expect(Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h).toBe(true)
      }
    }
  }
  // One or two, all most cards take, show about as large as a played card.
  expect(lostPlaces(played(card), 1)[0].w).toBe(card)
  expect(lostPlaces(played(card), 2)[0].w).toBeGreaterThan(card * 0.9)
})
