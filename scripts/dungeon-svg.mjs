// Draws the dungeon stone wall behind the table: node scripts/dungeon-svg.mjs
// Seeded, so running it again gives the same file. The light and edge shade are CSS (table.css).
import { writeFileSync } from 'node:fs'

const W = 1600
const H = 1000
const ROW = 88
const MIN_W = 140
const MAX_W = 240
const BASE = [44, 48, 44]
const JITTER = 0.08
const MOSS = 0.3

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const r = rng(23)
const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
const stones = []
const shades = []
const cracks = []
const moss = []

for (let y = -20; y < H + 20; y += ROW) {
  let x = -Math.round(r() * MAX_W)
  while (x < W + 20) {
    const w = Math.round(MIN_W + r() * (MAX_W - MIN_W))
    const k = (r() - 0.5) * JITTER
    const col = BASE.map((v) => Math.max(0, Math.min(255, Math.round(v + k * 255))))
    const rx = 4 + Math.floor(r() * 8)
    const box = `x="${x}" y="${y + 3}" width="${w - 7}" height="${ROW - 7}" rx="${rx}"`
    stones.push(`<rect ${box} fill="${hex(col)}"/>`)
    shades.push(`<rect ${box}/>`)
    if (r() < 0.35) {
      const cx = Math.round(x + r() * w)
      const a = Math.round((r() - 0.5) * 30)
      const b = Math.round((r() - 0.5) * 30)
      cracks.push(`M${cx} ${y + 3}l${a} ${Math.round(ROW * 0.5)}l${b} ${Math.round(ROW * 0.4)}`)
    }
    if (r() < MOSS) {
      const cx = Math.round(x + r() * w)
      const rxm = Math.round(20 + r() * 40)
      const rym = Math.round(6 + r() * 8)
      // Moss stays faint so names drawn over it keep their contrast.
      const op = (0.25 + r() * 0.15).toFixed(2)
      moss.push(
        `<ellipse cx="${cx}" cy="${y + ROW - 4}" rx="${rxm}" ry="${rym}" fill-opacity="${op}"/>`,
      )
    }
    x += w
  }
}

const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">`,
  '<defs><linearGradient id="s" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient></defs>',
  `<rect width="${W}" height="${H}" fill="#0b0d0b"/>`,
  ...stones,
  `<g fill="url(#s)">${shades.join('')}</g>`,
  `<path d="${cracks.join('')}" stroke="#000" stroke-opacity=".35" stroke-width="2" fill="none"/>`,
  `<g fill="#3e5a2a">${moss.join('')}</g>`,
  '</svg>',
  '',
].join('\n')

writeFileSync(new URL('../src/table/dungeon.svg', import.meta.url), svg)
console.log(`src/table/dungeon.svg: ${svg.length} bytes`)
