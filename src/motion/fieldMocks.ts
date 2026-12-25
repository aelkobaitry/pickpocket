// Mock looks for the Giant Shield's force field, for the owner to pick from. Never merged.
export type FieldLook = 'line' | 'wall' | 'round' | 'cracked' | 'panes'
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
const SPRING = 'linear(0, 0.22 9%, 0.69 22%, 1.06 38%, 1.1 46%, 1.03 62%, 0.99 78%, 1)'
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
  // The fan's edge on the piles' side and its foot, `g` px out from the cards, smoothed.
  edge(g: number, foot?: number): { top: Pt[]; bottom: Pt[] }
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
  const edge = (g: number, foot = g) => {
    const step = 1
    const base = new Map<number, [number, number]>()
    const n = Math.floor((right - left) / step)
    for (let i = 0; i <= n; i++) {
      const s = span(Math.min(right - 0.01, left + 0.01 + i * step))
      if (s) base.set(i, s)
    }
    const top: Pt[] = []
    const bottom: Pt[] = []
    const r = Math.ceil(g / step)
    for (let i = -r; i <= n + r; i++) {
      let lo = Infinity
      let hi = -Infinity
      for (let d = -r; d <= r; d++) {
        const s = base.get(i + d)
        const k = 1 - (d * step) ** 2 / (g * g)
        if (!s || k < 0) continue
        lo = Math.min(lo, s[0] - g * Math.sqrt(k))
        hi = Math.max(hi, s[1] + foot * Math.sqrt(k))
      }
      if (lo <= hi) {
        top.push([left + i * step, lo])
        bottom.push([left + i * step, hi])
      }
    }
    // Rounds off the steps between one card's corner and the next, but not the fan's own ends.
    const smooth = (pts: Pt[]) =>
      pts.map(([x], i): Pt => {
        const reach = Math.min(9, i, pts.length - 1 - i)
        let sum = 0
        for (let d = -reach; d <= reach; d++) sum += pts[i + d][1]
        return [x, sum / (2 * reach + 1)]
      })
    return { top: smooth(top), bottom: smooth(bottom) }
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
    <filter id="${id}s" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="2"/></filter>
    <linearGradient id="${id}up" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b98aff" stop-opacity=".6"/><stop offset=".45" stop-color="#9e5cff" stop-opacity=".2"/><stop offset="1" stop-color="#9e5cff" stop-opacity="0"/></linearGradient>
    <linearGradient id="${id}pane" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset=".35" stop-color="#c79bff" stop-opacity=".34"/><stop offset="1" stop-color="#7a3be0" stop-opacity=".12"/></linearGradient>
    <linearGradient id="${id}steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9aa6bf"/><stop offset=".3" stop-color="#5a6580"/><stop offset="1" stop-color="#262c3f"/></linearGradient>
    <radialGradient id="${id}disc" cx=".42" cy=".36" r=".75"><stop offset="0" stop-color="#5d6883"/><stop offset=".6" stop-color="#394159"/><stop offset="1" stop-color="#1d2233"/></radialGradient>
    <radialGradient id="${id}gem"><stop offset="0" stop-color="#fffbe0"/><stop offset=".45" stop-color="#ffd95a"/><stop offset="1" stop-color="#f09a1c"/></radialGradient>`
  // Names, badges and counts stay in front of the field.
  const mask = add(defs, 'mask', { id: `${id}m`, maskUnits: 'userSpaceOnUse', x: -50, y: -50 })
  mask.setAttribute('width', String(window.innerWidth + 100))
  mask.setAttribute('height', String(window.innerHeight + 100))
  add(mask, 'rect', { x: -50, y: -50, width: '120%', height: '120%', fill: '#fff' })
  for (const w of at.words) {
    add(mask, 'rect', {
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
  const gap = Math.max(2, Math.min(at.mine ? 7 : 5, at.room - 2))
  const draw = { line, wall, round, cracked, panes }[look]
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
  const { top, bottom } = fan.edge(g, foot)
  return { top, bottom, whole: pathOf([...top, ...bottom.toReversed()]) }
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

// A line of light runs round the whole fan from its foot and closes on the piles' side.
function line({ id, root, fan, mine, gap }: Art) {
  const { top, bottom, whole } = shapeOf(fan, gap, mine ? 3 : gap)
  const mid = (pts: Pt[]) => Math.floor(pts.length / 2)
  const halves = [
    [...bottom.slice(0, mid(bottom) + 1).toReversed(), ...top.slice(0, mid(top) + 1)],
    [...bottom.slice(mid(bottom)), ...top.slice(mid(top)).toReversed()],
  ]
  const wash = add(root, 'path', { d: whole, fill: `url(#${id}up)` })
  move(wash, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0.55 }], 900, 430)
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
  const [x, y] = top[mid(top)]
  const flare = add(root, 'g')
  flare.style.cssText = `transform-box:fill-box;transform-origin:center`
  const s = mine ? 26 : 16
  add(flare, 'path', {
    d: `M${x} ${y - s * 0.5}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s * 0.5}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s * 0.5}Z`,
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
    440,
  )
  pulse(root, whole, 520, '#e6d3ff', mine ? 1.03 : 1.1)
}

// Plates of the shield stand up in a row between the cards and the piles, along the fan's curve.
function wall({ id, root, fan, mine }: Art) {
  const { top } = fan.edge(mine ? 5 : 4)
  const cut = mine ? 10 : 7
  const row = top.slice(cut, -cut)
  const tall = mine ? 17 : 13
  const wide = mine ? 27 : 15
  const reach = [0]
  for (let i = 1; i < row.length; i++) {
    reach.push(reach[i - 1] + Math.hypot(row[i][0] - row[i - 1][0], row[i][1] - row[i - 1][1]))
  }
  const len = reach[reach.length - 1]
  const n = Math.max(3, Math.round(len / wide) | 1)
  const on = (s: number): Pt => {
    const i = Math.min(
      row.length - 1,
      reach.findIndex((r) => r >= s - 1e-6),
    )
    return row[i < 0 ? row.length - 1 : i]
  }
  const glow = add(root, 'path', {
    d: pathOf(row, false),
    fill: 'none',
    stroke: '#ffcf4d',
    'stroke-width': tall,
    'stroke-linecap': 'round',
    filter: `url(#${id}b)`,
  })
  move(glow, [{ opacity: 0 }, { opacity: 0.95, offset: 0.3 }, { opacity: 0.5 }], 800, 420)
  for (let i = 0; i < n; i++) {
    const a = on((len * i) / n)
    const b = on((len * (i + 1)) / n)
    const turn = Math.atan2(b[1] - a[1], b[0] - a[0])
    const w = Math.hypot(b[0] - a[0], b[1] - a[1])
    const g = add(root, 'g', {
      transform: `translate(${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}) rotate(${f((turn * 180) / Math.PI)})`,
    })
    const plate = add(g, 'g')
    const h = tall
    const k = w / 2 + 0.6
    add(plate, 'path', {
      d: `M${f(-k)} 0L${f(-k)} ${-h * 0.72}L0 ${-h}L${f(k)} ${-h * 0.72}L${f(k)} 0L0 ${h * 0.16}Z`,
      fill: `url(#${id}steel)`,
      stroke: '#10131f',
      'stroke-width': 1,
      'stroke-linejoin': 'round',
    })
    add(plate, 'path', {
      d: `M${f(-k + 1.2)} ${-h * 0.7}L0 ${f(-h + 1.3)}L${f(k - 1.2)} ${-h * 0.7}`,
      fill: 'none',
      stroke: '#dfe6f5',
      'stroke-width': 1,
      opacity: 0.8,
    })
    const gem = add(plate, 'path', {
      d: `M0 ${-h * 0.76}L${f(w * 0.2)} ${-h * 0.42}L0 ${-h * 0.08}L${f(-w * 0.2)} ${-h * 0.42}Z`,
      fill: `url(#${id}gem)`,
    })
    const wait = Math.abs(i - (n - 1) / 2) * 34
    move(
      plate,
      [
        { opacity: 0, transform: `translateY(${h * 0.9}px) scaleY(.2)` },
        { opacity: 1, offset: 0.3 },
        { opacity: 1, transform: 'none' },
      ],
      420,
      wait,
      SPRING,
    )
    move(gem, [{ opacity: 0.15 }, { opacity: 1, offset: 0.4 }, { opacity: 0.85 }], 520, 340 + wait)
  }
}

// The shield from the card's art drops in front of the cards, then opens into light.
function round({ id, root, fan, mine, gap, face }: Art) {
  const ys = fan.edge(0.01)
  const high = Math.max(...ys.bottom.map((p) => p[1])) - Math.min(...ys.top.map((p) => p[1]))
  const r = mine ? high * 0.56 : Math.min(44, Math.max(high * 0.62, (fan.right - fan.left) * 0.4))
  const { whole } = shapeOf(fan, gap, mine ? 3 : gap)
  const aura = add(root, 'path', { d: whole, fill: '#ffcf4d', filter: `url(#${id}b)` })
  move(aura, [{ opacity: 0 }, { opacity: 0.75, offset: 0.2 }, { opacity: 0.25 }], 1100, 240)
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
  const rnd = seeded(77)
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * 2 * Math.PI + rnd() * 0.3
    const d = (i % 3 === 0 ? 0.42 : 0.62) * r
    const s = r * (0.07 + rnd() * 0.07)
    add(lights, 'path', {
      d: `M${f(-s)} ${f(-s * 0.7)}L${f(s * 0.8)} ${f(-s)}L${f(s)} ${f(s * 0.6)}L${f(-s * 0.6)} ${f(s)}Z`,
      transform: `translate(${f(Math.cos(a) * d)} ${f(Math.sin(a) * d)}) rotate(${f(rnd() * 90)})`,
      fill: '#ffe685',
    })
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
  pulse(root, whole, 235, '#ffe9a0', mine ? 1.05 : 1.16)
  pulse(root, whole, 960, '#ffe9a0', mine ? 1.05 : 1.16)
}

// Pieces of light, cracked like the shield's face, snap together over the cards.
function cracked({ id, root, defs, fan, mine, gap }: Art) {
  const { top, bottom, whole } = shapeOf(fan, gap, mine ? 3 : gap)
  const clip = add(defs, 'clipPath', { id: `${id}c` })
  add(clip, 'path', { d: whole })
  const aura = add(root, 'path', { d: whole, fill: '#ffc63c', filter: `url(#${id}b)` })
  move(aura, [{ opacity: 0 }, { opacity: 0.55, offset: 0.4 }, { opacity: 0.28 }], 900, 150)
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
        fill: bright > 0.72 ? '#fff0ae' : '#ffd25e',
        'fill-opacity': bright > 0.72 ? 0.62 : 0.14 + bright * 0.18,
        stroke: '#fff3c0',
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
  const rim = add(root, 'path', { d: whole, fill: 'none', stroke: '#fff3c0', 'stroke-width': 1.6 })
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
