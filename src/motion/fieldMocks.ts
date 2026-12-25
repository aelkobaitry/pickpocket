// Mock looks for the Giant Shield's force field, for the owner to pick from. Never merged.
export type FieldLook = 'line' | 'hex' | 'round' | 'cracked' | 'panes'
export const LOOK_MS = 1900

interface Rect {
  x: number
  y: number
  w: number
  h: number
  rot: number
}
type Pt = [number, number]

const NS = 'http://www.w3.org/2000/svg'
const OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const rad = (d: number) => (d * Math.PI) / 180
const f = (n: number) => Math.round(n * 100) / 100
let ids = 0

function add(parent: Element, tag: string, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS(NS, tag) as SVGElement
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  parent.append(el)
  return el
}
function move(el: Element, frames: Keyframe[], duration: number, delay = 0, easing: string = OUT) {
  el.animate(frames, { duration, delay, easing, fill: 'both' })
}
function turnOf(el: Element | null): number {
  let sum = 0
  for (let at = el; at && at !== document.body; at = at.parentElement) {
    const r = getComputedStyle(at).rotate
    if (r && r !== 'none') sum += Number.parseFloat(r) || 0
  }
  return sum
}
// The same few numbers in every run.
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}
const pathOf = (pts: Pt[], close = true) =>
  pts.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join('') + (close ? 'Z' : '')

interface Fan {
  cards: Rect[]
  left: number
  right: number
  // The fan's outline `g` px out from the cards: a true arc along their tops and feet, the end
  // cards' own slant at the sides.
  edge(g: number, foot?: number): { top: Pt[]; bottom: Pt[]; around: Pt[] }
}

// The cards in the fan's own frame: its middle at 0,0 and the piles straight up.
function fanOf(cards: Rect[]): Fan {
  const corners = cards.map((c) => {
    const a = rad(c.rot)
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([sx, sy]): Pt => {
      const x = (sx * c.w) / 2
      const y = (sy * c.h) / 2
      return [c.x + x * Math.cos(a) - y * Math.sin(a), c.y + x * Math.sin(a) + y * Math.cos(a)]
    })
  })
  const xs = corners.flat().map((p) => p[0])
  const left = Math.min(...xs)
  const right = Math.max(...xs)
  const span = (u: number): [number, number] | null => {
    let lo = Infinity
    let hi = -Infinity
    for (const poly of corners) {
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = poly[i]
        const [bx, by] = poly[(i + 1) % 4]
        if (Math.min(ax, bx) > u || Math.max(ax, bx) < u) continue
        const ys = ax === bx ? [ay, by] : [ay + ((by - ay) * (u - ax)) / (bx - ax)]
        lo = Math.min(lo, ...ys)
        hi = Math.max(hi, ...ys)
      }
    }
    return lo <= hi ? [lo, hi] : null
  }
  const arc = (which: 0 | 1, out: number) => {
    const pts: Pt[] = []
    for (let u = left + 3; u <= right - 3; u += 1) {
      const s = span(u)
      if (s) pts.push([u, s[which]])
    }
    // Least squares through the cards' edges, then moved out until no card pokes through.
    const m = [0, 1, 2, 3, 4].map((k) => pts.reduce((t, [x]) => t + (x / 100) ** k, 0))
    const v = [0, 1, 2].map((k) => pts.reduce((t, [x, y]) => t + y * (x / 100) ** k, 0))
    const det = (a: number[][]) =>
      a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
      a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
      a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
    const mat = [0, 1, 2].map((r) => [0, 1, 2].map((c) => m[r + c]))
    const whole = det(mat)
    const k = [0, 1, 2].map(
      (c) => det(mat.map((row, r) => row.map((x, i) => (i === c ? v[r] : x)))) / whole,
    )
    const at = (x: number) => k[0] + k[1] * (x / 100) + k[2] * (x / 100) ** 2
    const sign = which === 0 ? -1 : 1
    const poke = Math.max(...pts.map(([x, y]) => (y - at(x)) * sign))
    return (x: number) => at(x) + sign * (poke * 0.75 + out)
  }
  const edge = (g: number, foot = g) => {
    const up = arc(0, g)
    const down = arc(1, foot)
    const first = cards.reduce((a, b) => (b.x < a.x ? b : a))
    const last = cards.reduce((a, b) => (b.x > a.x ? b : a))
    const corner = (c: Rect, sign: 1 | -1, y: (x: number) => number): Pt => {
      const a = rad(c.rot)
      const sx = c.x + sign * (c.w / 2 + g) * Math.cos(a)
      const sy = c.y + sign * (c.w / 2 + g) * Math.sin(a)
      let x = sx
      for (let i = 0; i < 8; i++) x = sx - (y(x) - sy) * Math.tan(a)
      return [x, y(x)]
    }
    const tl = corner(first, -1, up)
    const tr = corner(last, 1, up)
    const bl = corner(first, -1, down)
    const br = corner(last, 1, down)
    const along = (a: Pt, b: Pt, y?: (x: number) => number) => {
      const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])))
      return Array.from({ length: n }, (_, i): Pt => {
        const x = a[0] + ((b[0] - a[0]) * i) / n
        return [x, y ? y(x) : a[1] + ((b[1] - a[1]) * i) / n]
      })
    }
    const ring = [
      ...along([(bl[0] + br[0]) / 2, down((bl[0] + br[0]) / 2)], bl, down),
      ...along(bl, tl),
      ...along(tl, tr, up),
      ...along(tr, br),
      ...along(br, [(bl[0] + br[0]) / 2, down((bl[0] + br[0]) / 2)], down),
    ]
    // Rounds the four corners.
    const reach = Math.round(2 + g * 0.8)
    const n = ring.length
    const around = ring.map((_, i): Pt => {
      let x = 0
      let y = 0
      for (let d = -reach; d <= reach; d++) {
        const p = ring[(i + d + n) % n]
        x += p[0]
        y += p[1]
      }
      return [x / (2 * reach + 1), y / (2 * reach + 1)]
    })
    return { top: along(tl, tr, up), bottom: along(bl, br, down), around }
  }
  return { cards, left, right, edge }
}

function measure(scope: ParentNode, seat: string, you: string | null) {
  const mine = seat === you
  const box = mine
    ? scope.querySelector('.player-hand')
    : scope.querySelector(`.seat[data-seat-id="${CSS.escape(seat)}"]`)
  const cards = [
    ...(box?.querySelectorAll<HTMLElement>(mine ? '.hand > .card' : '.fan-card') ?? []),
  ]
  if (!box || cards.length === 0) return null
  const face = mine ? 0 : turnOf(box.querySelector('.fan-cards'))
  const placed = cards.map((el) => {
    const b = el.getBoundingClientRect()
    return {
      x: b.left + b.width / 2,
      y: b.top + b.height / 2,
      w: el.offsetWidth,
      h: el.offsetHeight,
      rot: turnOf(el) - face,
    }
  })
  const cx = (Math.min(...placed.map((c) => c.x)) + Math.max(...placed.map((c) => c.x))) / 2
  const cy = (Math.min(...placed.map((c) => c.y)) + Math.max(...placed.map((c) => c.y))) / 2
  const a = rad(-face)
  const local = placed.map((c) => {
    const x = c.x - cx
    const y = c.y - cy
    return { ...c, x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
  })
  const words = mine
    ? scope.querySelectorAll('.your-seat')
    : box.querySelectorAll('.seat-name, .turn-coin[data-on], .seat-marks > *, .stack-count')
  // How far out a line can go before the screen cuts it.
  const xs = placed.flatMap((c) => [c.x - c.w / 2, c.x + c.w / 2])
  const room = Math.min(Math.min(...xs), window.innerWidth - Math.max(...xs))
  return {
    mine,
    face,
    cx,
    cy,
    fan: fanOf(local),
    room,
    words: [...words].map((w) => w.getBoundingClientRect()),
  }
}

export function drawField(
  layer: Element,
  scope: ParentNode,
  seat: string,
  you: string | null,
  look: FieldLook,
) {
  const at = measure(scope, seat, you)
  if (!at) return
  const id = `ff${++ids}`
  const svg = add(layer, 'svg', { width: '100%', height: '100%', 'data-field-seat': seat })
  svg.style.cssText = 'position:absolute;inset:0;overflow:visible'
  const defs = add(svg, 'defs')
  defs.innerHTML = `
    <filter id="${id}b" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${at.mine ? 7 : 4.5}"/></filter>
    <filter id="${id}w" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="1.6"/></filter>
    <filter id="${id}s" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2"/></filter>
    <linearGradient id="${id}up" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b98aff" stop-opacity=".6"/><stop offset=".45" stop-color="#9e5cff" stop-opacity=".2"/><stop offset="1" stop-color="#9e5cff" stop-opacity="0"/></linearGradient>
    <linearGradient id="${id}wave" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9bcff" stop-opacity="0"/><stop offset=".85" stop-color="#ecdcff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity=".9"/></linearGradient>
    <linearGradient id="${id}pane" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${at.mine ? 0.4 : 0.55}"/><stop offset=".35" stop-color="#c79bff" stop-opacity="${at.mine ? 0.14 : 0.3}"/><stop offset="1" stop-color="#7a3be0" stop-opacity="${at.mine ? 0.05 : 0.12}"/></linearGradient>
    <linearGradient id="${id}steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9aa6bf"/><stop offset=".3" stop-color="#5a6580"/><stop offset="1" stop-color="#262c3f"/></linearGradient>
    <radialGradient id="${id}disc" cx=".42" cy=".36" r=".75"><stop offset="0" stop-color="#5d6883"/><stop offset=".6" stop-color="#394159"/><stop offset="1" stop-color="#1d2233"/></radialGradient>
    <radialGradient id="${id}gem"><stop offset="0" stop-color="#fffbe0"/><stop offset=".45" stop-color="#ffd95a"/><stop offset="1" stop-color="#f09a1c"/></radialGradient>`
  // Names, badges and counts stay in front of the field.
  const mask = add(defs, 'mask', { id: `${id}m`, maskUnits: 'userSpaceOnUse', x: -50, y: -50 })
  mask.setAttribute('width', String(window.innerWidth + 100))
  mask.setAttribute('height', String(window.innerHeight + 100))
  add(mask, 'rect', { x: -50, y: -50, width: '120%', height: '120%', fill: '#fff' })
  const holes = add(mask, 'g', { filter: `url(#${id}w)` })
  for (const w of at.words) {
    add(holes, 'rect', {
      x: w.left - 2,
      y: w.top,
      width: w.width + 4,
      height: w.height,
      rx: Math.min(12, w.height / 2),
      fill: '#000',
    })
  }
  const clear = add(svg, 'g', { mask: `url(#${id}m)` })
  const root = add(clear, 'g', {
    transform: `translate(${f(at.cx)} ${f(at.cy)}) rotate(${at.face})`,
  })
  move(svg, [{ opacity: 1 }, { opacity: 0 }], 300, LOOK_MS - 300, 'ease-in')
  const gap = Math.max(2, Math.min(at.mine ? 6 : 5, at.room - 3.5))
  const draw = { line, hex, round, cracked, panes }[look]
  draw({ id, root, defs, fan: at.fan, mine: at.mine, gap, face: at.face })
  setTimeout(() => svg.remove(), LOOK_MS)
}

interface Art {
  id: string
  root: SVGElement
  defs: SVGElement
  fan: Fan
  mine: boolean
  gap: number
  face: number
}

function shapeOf(fan: Fan, g: number, foot = g) {
  const edge = fan.edge(g, foot)
  return { ...edge, whole: pathOf(edge.around) }
}

// Light round the outline only, so the cards inside keep their colours.
function glowRound(art: Art, d: string, color: string, frames: Keyframe[], ms: number, delay = 0) {
  const { id, root, mine } = art
  const glow = add(root, 'path', {
    d,
    fill: 'none',
    stroke: color,
    'stroke-width': mine ? 12 : 8,
    filter: `url(#${id}b)`,
  })
  move(glow, frames, ms, delay)
}

function pulse(root: SVGElement, d: string, delay: number, color: string, grow = 1.1) {
  const ring = add(root, 'path', { d, fill: 'none', stroke: color, 'stroke-width': 2 })
  move(
    ring,
    [
      { opacity: 0, transform: 'scale(1)' },
      { opacity: 0.9, transform: 'scale(1)', offset: 0.05 },
      { opacity: 0, transform: `scale(${grow}, ${1 + (grow - 1) * 2.4})` },
    ],
    620,
    delay,
  )
}

// A line of light runs round the whole fan from its foot and closes on the piles' side, and a wave of
// light crosses the cards.
function line({ id, root, defs, fan, mine, gap }: Art) {
  const { top, bottom, around, whole } = shapeOf(fan, gap, mine ? 3 : gap)
  const turn = Math.round(around.length / 2)
  const halves = [around.slice(0, turn + 1), [...around.slice(turn), around[0]].toReversed()]
  const clip = add(defs, 'clipPath', { id: `${id}c` })
  add(clip, 'path', { d: whole })
  const inside = add(root, 'g', { 'clip-path': `url(#${id}c)` })
  const wash = add(inside, 'path', { d: whole, fill: `url(#${id}up)` })
  move(wash, [{ opacity: 0 }, { opacity: 0.9, offset: 0.25 }, { opacity: 0.35 }], 900, 430)
  const high = Math.max(...bottom.map((p) => p[1])) - Math.min(...top.map((p) => p[1]))
  const wave = add(inside, 'rect', {
    x: top[0][0] - 30,
    y: Math.min(...top.map((p) => p[1])) - high * 0.5,
    width: top[top.length - 1][0] - top[0][0] + 60,
    height: high * 0.5,
    fill: `url(#${id}wave)`,
  })
  move(
    wave,
    [
      { opacity: 0, transform: 'translateY(0)' },
      { opacity: 0.85, offset: 0.3 },
      { opacity: 0, transform: `translateY(${f(high * 1.4)}px)` },
    ],
    620,
    500,
    'cubic-bezier(.3,.2,.4,1)',
  )
  for (const half of halves) {
    const d = pathOf(half, false)
    for (const [stroke, width, filter, opacity] of [
      ['#9e5cff', mine ? 13 : 9, `url(#${id}b)`, 0.95],
      ['#c79bff', mine ? 5 : 4, `url(#${id}s)`, 0.95],
      ['#fbf5ff', mine ? 2.2 : 1.8, '', 1],
    ] as const) {
      const p = add(root, 'path', {
        d,
        fill: 'none',
        stroke,
        'stroke-width': width,
        'stroke-linecap': 'round',
        pathLength: 1,
        'stroke-dasharray': '1 1.2',
        opacity,
        ...(filter ? { filter } : {}),
      })
      move(
        p,
        [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        520,
        0,
        'cubic-bezier(.45,.05,.3,1)',
      )
    }
  }
  const [x, y] = around[turn]
  const flare = add(root, 'g')
  flare.style.cssText = `transform-box:fill-box;transform-origin:center`
  const s = mine ? 30 : 17
  add(flare, 'path', {
    d: `M${x} ${y - s * 0.45}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s * 0.45}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s * 0.45}Z`,
    fill: '#fff',
  })
  move(
    flare,
    [
      { opacity: 0, transform: 'scale(.2)' },
      { opacity: 1, transform: 'scale(1.2)', offset: 0.35 },
      { opacity: 0, transform: 'scale(.6)' },
    ],
    420,
    420,
  )
}

// Six-sided tiles, like the frame on the card backs, light up from the piles' side. They are bright
// at the edge and thin out over the cards.
function hex(art: Art) {
  const { id, root, defs, fan, mine, gap } = art
  const { top, bottom, around, whole } = shapeOf(fan, gap, mine ? 3 : gap)
  const clip = add(defs, 'clipPath', { id: `${id}c` })
  add(clip, 'path', { d: whole })
  glowRound(
    art,
    whole,
    '#8e4bff',
    [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0.7 }],
    900,
    60,
  )
  const cells = add(root, 'g', { 'clip-path': `url(#${id}c)` })
  const y0 = Math.min(...top.map((p) => p[1]))
  const y1 = Math.max(...bottom.map((p) => p[1]))
  const x0 = Math.min(...around.map((p) => p[0]))
  const x1 = Math.max(...around.map((p) => p[0]))
  const r = mine ? 13 : 8.2
  const across = r * Math.sqrt(3)
  const rim = r * (mine ? 2.6 : 2.4)
  const corner = (k: number, size: number): Pt => [
    Math.sin((k * Math.PI) / 3) * size,
    -Math.cos((k * Math.PI) / 3) * size,
  ]
  for (let j = -1; y0 + j * r * 1.5 < y1 + r; j++) {
    for (let i = -1; x0 + i * across < x1 + across; i++) {
      const x = x0 + (i + (j & 1 ? 0.5 : 0)) * across
      const y = y0 + j * r * 1.5
      const near = Math.min(...around.map(([px, py]) => Math.hypot(px - x, py - y)))
      const edge = Math.max(0, 1 - near / rim)
      const g = add(cells, 'g', { transform: `translate(${f(x)} ${f(y)})` })
      const tile = add(g, 'path', {
        d: pathOf([0, 1, 2, 3, 4, 5].map((k) => corner(k, r - (mine ? 0.9 : 0.7)))),
        fill: '#a566ff',
        'fill-opacity': f(0.05 + 0.4 * edge),
        stroke: '#e9d7ff',
        'stroke-width': mine ? 1.1 : 0.8,
        'stroke-opacity': f(0.16 + 0.74 * edge),
      })
      const wait = ((y - y0) / (y1 - y0)) * 260 + (Math.abs(x) / (x1 - x0)) * 260
      move(
        tile,
        [
          { opacity: 0, transform: 'scale(.35)' },
          { opacity: 1, transform: 'scale(1.06)', offset: 0.6 },
          { opacity: 1, transform: 'none' },
        ],
        320,
        wait,
      )
      const flash = add(g, 'path', {
        d: pathOf([0, 1, 2, 3, 4, 5].map((k) => corner(k, r - 1))),
        fill: '#f6ecff',
      })
      move(
        flash,
        [{ opacity: 0 }, { opacity: 0.3 + 0.45 * edge, offset: 0.3 }, { opacity: 0 }],
        360,
        wait + 60,
      )
    }
  }
  const line = add(root, 'path', { d: whole, fill: 'none', stroke: '#f6ecff', 'stroke-width': 1.8 })
  move(line, [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0.85 }], 600, 260)
}

// The shield from the card's art drops in front of the cards, then opens into light.
function round(art: Art) {
  const { id, root, fan, mine, gap, face } = art
  const ys = fan.edge(0.01)
  const high = Math.max(...ys.bottom.map((p) => p[1])) - Math.min(...ys.top.map((p) => p[1]))
  const r = mine ? high * 0.56 : Math.min(44, Math.max(high * 0.62, (fan.right - fan.left) * 0.4))
  const { whole } = shapeOf(fan, gap, mine ? 3 : gap)
  glowRound(
    art,
    whole,
    '#ffb52e',
    [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0.45 }],
    1100,
    230,
  )
  const g = add(add(root, 'g', { transform: `rotate(${-face})` }), 'g')
  add(g, 'circle', {
    r: r * 1.02,
    fill: '#0b0d17',
    opacity: 0.5,
    cy: r * 0.07,
    filter: `url(#${id}s)`,
  })
  add(g, 'circle', { r, fill: '#1b2030' })
  add(g, 'circle', {
    r: r * 0.92,
    fill: 'none',
    stroke: `url(#${id}steel)`,
    'stroke-width': r * 0.16,
  })
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * 2 * Math.PI
    add(g, 'path', {
      d: `M${f(Math.cos(a) * r * 0.84)} ${f(Math.sin(a) * r * 0.84)}L${f(Math.cos(a) * r)} ${f(Math.sin(a) * r)}`,
      stroke: '#141826',
      'stroke-width': Math.max(1, r * 0.035),
    })
  }
  add(g, 'circle', { r: r * 0.83, fill: `url(#${id}disc)`, stroke: '#0f1220', 'stroke-width': 1 })
  for (const t of [-0.42, 0, 0.42]) {
    const e = Math.sqrt(0.83 ** 2 - t * t) * r
    add(g, 'path', {
      d: `M${f(-e)} ${f(t * r)}L${f(e)} ${f(t * r)}`,
      transform: 'rotate(38)',
      stroke: '#151a29',
      'stroke-width': Math.max(1, r * 0.03),
    })
  }
  const lights = add(g, 'g')
  const rnd = seeded(91)
  // Broken slabs of light round the middle, as on the card.
  for (const [ring, count, thick] of [
    [0.45, 7, 0.13],
    [0.67, 11, 0.14],
  ]) {
    for (let i = 0; i < count; i++) {
      const a0 = ((i + 0.12 + rnd() * 0.2) / count) * 2 * Math.PI
      const a1 = ((i + 0.62 + rnd() * 0.25) / count) * 2 * Math.PI
      const d0 = (ring - thick * (0.3 + rnd() * 0.3)) * r
      const d1 = (ring + thick * (0.3 + rnd() * 0.3)) * r
      const at = (a: number, d: number): Pt => [Math.cos(a) * d, Math.sin(a) * d]
      add(lights, 'path', {
        d: pathOf([at(a0, d0), at(a0 + 0.05, d1), at(a1, d1 * 0.98), at(a1 - 0.06, d0)]),
        fill: rnd() > 0.4 ? '#ffe685' : '#ffc94a',
        stroke: '#fff7cf',
        'stroke-width': Math.max(0.5, r * 0.012),
      })
    }
  }
  const heart = add(g, 'g')
  add(heart, 'circle', { r: r * 0.36, fill: '#ffb52e', opacity: 0.8, filter: `url(#${id}b)` })
  add(heart, 'circle', { r: r * 0.24, fill: `url(#${id}gem)` })
  move(
    g,
    [
      { opacity: 0, transform: 'scale(1.9)', easing: 'cubic-bezier(.5,0,.9,.5)' },
      { opacity: 1, transform: 'scale(.93)', offset: 0.17, easing: OUT },
      { opacity: 1, transform: 'scale(1)', offset: 0.27 },
      { opacity: 1, transform: 'scale(1)', offset: 0.72, easing: 'ease-in' },
      { opacity: 0, transform: 'scale(1.22)' },
    ],
    1350,
    0,
    'linear',
  )
  move(lights, [{ opacity: 0.1 }, { opacity: 1, offset: 0.4 }, { opacity: 0.85 }], 500, 230)
  move(
    heart,
    [
      { opacity: 0.2, transform: 'scale(.5)' },
      { opacity: 1, transform: 'scale(1.35)', offset: 0.4 },
      { opacity: 1, transform: 'scale(1)' },
    ],
    500,
    230,
  )
  pulse(root, whole, 235, '#ffe9a0', mine ? 1.04 : 1.14)
}

// Pieces of light, cracked like the shield's face, snap together over the cards.
function cracked(art: Art) {
  const { id, root, defs, fan, mine, gap } = art
  const { top, bottom, whole } = shapeOf(fan, gap, mine ? 3 : gap)
  const clip = add(defs, 'clipPath', { id: `${id}c` })
  add(clip, 'path', { d: whole })
  glowRound(
    art,
    whole,
    '#ff9d1c',
    [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0.75 }],
    900,
    200,
  )
  const cells = add(root, 'g', { 'clip-path': `url(#${id}c)` })
  const y0 = Math.min(...top.map((p) => p[1]))
  const y1 = Math.max(...bottom.map((p) => p[1]))
  const x0 = top[0][0]
  const x1 = top[top.length - 1][0]
  const size = mine ? 27 : 14
  const nx = Math.max(3, Math.round((x1 - x0) / size))
  const ny = Math.max(3, Math.round((y1 - y0) / size))
  const rnd = seeded(4321)
  const knot = Array.from({ length: ny + 1 }, (_, j) =>
    Array.from({ length: nx + 1 }, (_, i): Pt => [
      x0 + ((x1 - x0) * i) / nx + (i > 0 && i < nx ? (rnd() - 0.5) * size * 0.85 : 0),
      y0 + ((y1 - y0) * j) / ny + (j > 0 && j < ny ? (rnd() - 0.5) * size * 0.85 : 0),
    ]),
  )
  const far = Math.hypot((x1 - x0) / 2, (y1 - y0) / 2)
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const quad = [knot[j][i], knot[j][i + 1], knot[j + 1][i + 1], knot[j + 1][i]]
      const mx = quad.reduce((s, p) => s + p[0], 0) / 4
      const my = quad.reduce((s, p) => s + p[1], 0) / 4
      const inner = quad.map(([x, y]): Pt => {
        const d = Math.hypot(x - mx, y - my)
        const k = Math.max(0, d - (mine ? 1.7 : 1.1)) / d
        return [(x - mx) * k, (y - my) * k]
      })
      const bright = rnd()
      const g = add(cells, 'g', { transform: `translate(${f(mx)} ${f(my)})` })
      const cell = add(g, 'path', {
        d: pathOf(inner),
        fill: bright > 0.8 ? `url(#${id}gem)` : '#ffab1f',
        'fill-opacity': bright > 0.8 ? 0.72 : 0.03 + bright * 0.1,
        stroke: '#ffd766',
        'stroke-width': mine ? 1.1 : 0.8,
        'stroke-opacity': 0.85,
      })
      const wait = (Math.hypot(mx, my) / far) * 330
      move(
        cell,
        [
          {
            opacity: 0,
            transform: `translate(${f(mx * 0.12)}px, ${f(my * 0.5 - 8)}px) scale(.3) rotate(${f((rnd() - 0.5) * 70)}deg)`,
          },
          { opacity: 1, offset: 0.4 },
          { opacity: 1, transform: 'none' },
        ],
        340,
        wait,
      )
      move(g, [{ opacity: 1 }, { opacity: 0 }], 260, 1180 + (330 - wait) * 0.9, 'ease-in')
    }
  }
  const rim = add(root, 'path', { d: whole, fill: 'none', stroke: '#fff1b8', 'stroke-width': 1.8 })
  move(rim, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0.7 }], 500, 400)
}

// Each card gets its own pane of light, one after another along the fan.
function panes({ id, root, defs, fan, mine }: Art) {
  const n = fan.cards.length
  const step = Math.min(55, 380 / n)
  const box = (c: Rect, out: number) => ({
    x: f(-c.w / 2 - out),
    y: f(-c.h / 2 - out),
    width: f(c.w + 2 * out),
    height: f(c.h + 2 * out),
    rx: f(c.w * 0.08 + out),
  })
  const place = (c: Rect) => `translate(${f(c.x)} ${f(c.y)}) rotate(${f(c.rot)})`
  fan.cards.forEach((c, i) => {
    const out = mine ? 3 : 2.2
    const halo = add(add(root, 'g', { transform: place(c) }), 'rect', {
      ...box(c, out),
      fill: 'none',
      stroke: '#9e5cff',
      'stroke-width': mine ? 9 : 6,
      filter: `url(#${id}b)`,
    })
    move(halo, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0.6 }], 700, i * step)
  })
  fan.cards.forEach((c, i) => {
    const m = add(defs, 'mask', {
      id: `${id}p${i}`,
      maskUnits: 'userSpaceOnUse',
      x: -1000,
      y: -1000,
      width: 2000,
      height: 2000,
    })
    add(m, 'rect', { x: -1000, y: -1000, width: 2000, height: 2000, fill: '#fff' })
    for (const later of fan.cards.slice(i + 1)) {
      add(m, 'rect', { ...box(later, mine ? 3 : 2.2), transform: place(later), fill: '#000' })
    }
    const g = add(add(root, 'g', { mask: `url(#${id}p${i})` }), 'g', { transform: place(c) })
    const pane = add(g, 'rect', {
      ...box(c, mine ? 3 : 2.2),
      fill: `url(#${id}pane)`,
      stroke: '#f4eaff',
      'stroke-width': mine ? 1.8 : 1.3,
    })
    move(
      pane,
      [
        { opacity: 0, transform: `translateY(${mine ? 16 : 9}px)` },
        { opacity: 1, transform: `translateY(${mine ? -3 : -2}px)`, offset: 0.5 },
        { opacity: 1, transform: 'none' },
      ],
      420,
      i * step,
    )
    const flash = add(g, 'rect', { ...box(c, 0), fill: '#fff' })
    move(
      flash,
      [{ opacity: 0 }, { opacity: 0.55, offset: 0.25 }, { opacity: 0 }],
      420,
      120 + i * step,
    )
    move(
      flash,
      [{ opacity: 0 }, { opacity: 0.3, offset: 0.4 }, { opacity: 0 }],
      380,
      900 + i * step,
    )
  })
}
