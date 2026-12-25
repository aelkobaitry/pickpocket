// Mock looks for the Giant Shield's force field, for the owner to pick from. Never merged.
export type FieldLook = 'glass' | 'mirror' | 'flare' | 'hexes'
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
  points: Pt[]
}

// The cards in the fan's own frame: its middle at 0,0 and the piles straight up.
function fanOf(cards: Rect[], beside: Rect[]): Fan {
  const corners = [...cards, ...beside].map((c) => {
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
  return { cards, left, right, points: corners.flat() }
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
  const placeOf = (el: HTMLElement) => {
    const b = el.getBoundingClientRect()
    return {
      x: b.left + b.width / 2,
      y: b.top + b.height / 2,
      w: el.offsetWidth,
      h: el.offsetHeight,
      rot: turnOf(el) - face,
    }
  }
  const placed = cards.map(placeOf)
  // On a computer the Giant Shield lies beside the fan, so the barrier takes it in.
  const laid = mine
    ? []
    : [...box.querySelectorAll<HTMLElement>('.seat-front-card')]
        .filter((el) => el.offsetWidth > 0)
        .map(placeOf)
  const cx = (Math.min(...placed.map((c) => c.x)) + Math.max(...placed.map((c) => c.x))) / 2
  const cy = (Math.min(...placed.map((c) => c.y)) + Math.max(...placed.map((c) => c.y))) / 2
  const a = rad(-face)
  const local = (c: Rect) => {
    const x = c.x - cx
    const y = c.y - cy
    return { ...c, x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
  }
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
    fan: fanOf(placed.map(local), laid.map(local)),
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
    <linearGradient id="${id}ray"><stop offset="0" stop-color="#f2fbff" stop-opacity=".95"/><stop offset=".3" stop-color="#7fcbff" stop-opacity=".6"/><stop offset="1" stop-color="#2f86ff" stop-opacity="0"/></linearGradient>
    <filter id="${id}g" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${at.mine ? 11 : 7}"/></filter>`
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
  const dome = domeOf(defs, id, at.fan, at.mine, at.room)
  const draw = { glass, mirror, flare, hexes }[look]
  draw({ id, root, defs, mine: at.mine, dome })
  setTimeout(() => svg.remove(), LOOK_MS)
}

interface Dome {
  a: number
  b: number
  foot: number
  // A point of the barrier: t runs from -1 at one foot over 0 at the front to 1 at the other foot.
  // `out` moves it off the outline, all of it at the front and none at the feet when `lean` is set.
  at(t: number, out?: number, lean?: boolean): Pt
  curve(out?: number, lean?: boolean): Pt[]
  // 1 at the front, 0 at the feet.
  front(y: number): number
}

interface Art {
  id: string
  root: SVGElement
  defs: SVGElement
  mine: boolean
  dome: Dome
}

// A half circle that stands round the fan with its front to the piles. Where the screen leaves no
// room beside the cards it squares up just enough to clear their corners.
function domeOf(defs: SVGElement, id: string, fan: Fan, mine: boolean, room: number): Dome {
  const mid = (fan.left + fan.right) / 2
  const half = (fan.right - fan.left) / 2
  const foot = Math.max(...fan.points.map((p) => p[1])) + (mine ? 4 : 3)
  const tall = foot - Math.min(...fan.points.map((p) => p[1]))
  const beside = mine ? Math.max(3, Math.min(tall * 0.62, room - 3)) : 19
  const a = half + beside
  const tight = beside < 24 && mine
  const b = tall + (mine ? (tight ? 22 : 27) : 20)
  const crown = tight ? 15 : 0
  let n = 2
  const height = (x: number) =>
    (b - crown * (x / a) ** 2) * (1 - Math.min(1, Math.abs(x / a)) ** n) ** (1 / n)
  while (n < 14 && fan.points.some(([x, y]) => foot - y + 3 > height(x - mid))) n += 0.1
  // Even steps along the curve, so its front bends as smoothly as its sides.
  const dense: { p: Pt; s: number }[] = []
  for (let i = 0; i <= 4000; i++) {
    const angle = ((i / 4000) * Math.PI) / 2
    const x = a * Math.sin(angle) ** (n > 3 ? 1 : 2 / n)
    const p: Pt = [x, height(x)]
    const before = dense[i - 1]
    dense.push({ p, s: before ? before.s + Math.hypot(p[0] - before.p[0], p[1] - before.p[1]) : 0 })
  }
  const long = dense[4000].s
  const half1 = Array.from({ length: 401 }, (_, k) => {
    const want = (long * k) / 400
    return dense.find((d) => d.s >= want - 1e-6)!.p
  })
  const raw = (t: number): Pt => {
    const k = Math.min(400, Math.abs(t) * 400)
    const lo = half1[Math.floor(k)]
    const hi = half1[Math.ceil(k)]
    const w = k - Math.floor(k)
    return [Math.sign(t) * (lo[0] + (hi[0] - lo[0]) * w), lo[1] + (hi[1] - lo[1]) * w]
  }
  const point = (t: number, out = 0, lean = false): Pt => {
    const [x, y] = raw(t)
    if (!out) return [mid + x, foot - y]
    const [x0, y0] = raw(Math.max(-1, t - 0.02))
    const [x1, y1] = raw(Math.min(1, t + 0.02))
    const len = Math.hypot(x1 - x0, y1 - y0) || 1
    const push = out * (lean ? Math.max(0, y / b) ** 0.9 : 1)
    return [mid + x - ((y1 - y0) / len) * push, foot - y - ((x1 - x0) / len) * push]
  }
  const front = (y: number) => Math.max(0, Math.min(1, (foot - y) / b))
  const fade = add(defs, 'linearGradient', {
    id: `${id}fade`,
    gradientUnits: 'userSpaceOnUse',
    x1: 0,
    x2: 0,
    y1: foot - b,
    y2: foot,
  })
  for (const [at, v] of [
    [0, 1],
    [0.3, 0.86],
    [0.62, 0.42],
    [0.86, 0.12],
    [1, 0],
  ]) {
    add(fade, 'stop', { offset: at, 'stop-color': '#fff', 'stop-opacity': v })
  }
  const big = { x: mid - a - 80, y: foot - b - 80, width: 2 * a + 160, height: b + 110 }
  const strong = add(defs, 'mask', { id: `${id}f`, maskUnits: 'userSpaceOnUse', ...big })
  add(strong, 'rect', { ...big, fill: `url(#${id}fade)` })
  // The barrier wraps back from its front to both feet.
  const reveal = add(defs, 'mask', { id: `${id}r`, maskUnits: 'userSpaceOnUse', ...big })
  const steps = 80
  const line = (out: number, lean: boolean, from: number, to: number) =>
    Array.from({ length: steps + 1 }, (_, i) => point(from + ((to - from) * i) / steps, out, lean))
  for (const side of [-1, 1]) {
    const p = add(reveal, 'path', {
      d: pathOf(line(0, false, -0.2 * side, side), false),
      fill: 'none',
      stroke: '#fff',
      'stroke-width': mine ? 150 : 90,
      pathLength: 1,
      'stroke-dasharray': '1 1.3',
      filter: `url(#${id}g)`,
    })
    move(p, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 520, 60, 'cubic-bezier(.3,.1,.3,1)')
  }
  return {
    a,
    b,
    foot,
    at: point,
    curve: (out = 0, lean = false) => line(out, lean, -1, 1),
    front,
  }
}

const between = (outer: Pt[], inner: Pt[]) => pathOf([...outer, ...inner.toReversed()])

// What every version shares: the glow, the solid front that thins out round the sides, the bright
// edge, and light running out to it from the player.
function body(art: Art, thick: number, solid = 1) {
  const { id, root, defs, mine, dome } = art
  const grad = (name: string, stops: [number, string, number][]) => {
    const g = add(defs, 'linearGradient', {
      id: `${id}${name}`,
      gradientUnits: 'userSpaceOnUse',
      x1: 0,
      x2: 0,
      y1: dome.foot - dome.b,
      y2: dome.foot,
    })
    for (const [offset, color, opacity] of stops) {
      add(g, 'stop', { offset, 'stop-color': color, 'stop-opacity': opacity })
    }
    return `url(#${id}${name})`
  }
  const strong = add(root, 'g', { mask: `url(#${id}f)` })
  const wrap = add(strong, 'g', { mask: `url(#${id}r)` })
  const inside = pathOf(dome.curve())
  const tint = add(wrap, 'path', {
    d: inside,
    fill: grad('tint', [
      [0, '#4fb2ff', 0.42],
      [0.4, '#2f7dff', 0.13],
      [1, '#2f7dff', 0.02],
    ]),
  })
  move(tint, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0.8 }], 900, 100)
  const glow = add(wrap, 'path', {
    d: between(dome.curve(mine ? 5 : 4, true), dome.curve(-thick * 0.7, true)),
    fill: '#1f6bff',
    filter: `url(#${id}g)`,
  })
  move(glow, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0.8 }], 900, 40)
  const shell = add(wrap, 'path', {
    d: between(dome.curve(), dome.curve(-thick, true)),
    fill: grad('shell', [
      [0, '#d8f4ff', 0.92 * solid],
      [0.16, '#66c2ff', 0.72 * solid],
      [0.5, '#2f86ff', 0.5 * solid],
      [1, '#2f86ff', 0.3 * solid],
    ]),
  })
  move(shell, [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0.85 }], 700, 40)
  return { wrap, strong, inside }
}

function rim({ id, mine, dome }: Art, wrap: SVGElement) {
  const w = mine ? 4.2 : 3
  for (const [out, color, filter] of [
    [w * 1.1, '#6cc6ff', `url(#${id}s)`],
    [w * 0.5, '#f4fcff', ''],
  ] as const) {
    add(wrap, 'path', {
      d: between(dome.curve(out, true), dome.curve(-out - 0.4, true)),
      fill: color,
      stroke: color,
      'stroke-width': 0.8,
      ...(filter ? { filter } : {}),
    })
  }
}

// Rings of light run from the player out to the barrier.
function ripples({ dome }: Art, into: SVGElement, delays: number[]) {
  for (const delay of delays) {
    const [mx] = dome.at(0)
    const g = add(into, 'g', { transform: `translate(${f(mx)} ${f(dome.foot)})` })
    const ring = add(g, 'path', {
      d: pathOf(
        dome.curve().map(([x, y]): Pt => [x - mx, y - dome.foot]),
        false,
      ),
      fill: 'none',
      stroke: '#bfeaff',
      'stroke-width': 1.6,
    })
    move(
      ring,
      [
        { opacity: 0, transform: 'scale(.45)' },
        { opacity: 0.75, offset: 0.6 },
        { opacity: 0, transform: 'scale(1)' },
      ],
      620,
      delay,
      'cubic-bezier(.2,.6,.4,1)',
    )
  }
}

// The hit of light at the very front as the barrier forms.
function strike({ id, root, mine, dome }: Art) {
  const [x, y] = dome.at(0)
  const wide = dome.a * (mine ? 0.5 : 0.62)
  const g = add(root, 'g', { transform: `translate(${f(x)} ${f(y)})` })
  for (const [k, color, filter] of [
    [1, '#4aa8ff', `url(#${id}b)`],
    [0.8, '#ffffff', `url(#${id}s)`],
  ] as const) {
    const bow = (wide * k) ** 2 / (2.4 * dome.a)
    const lens = add(g, 'path', {
      d: `M${f(-wide * k)} ${f(bow)}Q0 ${f(-bow - (mine ? 14 : 9) * k)} ${f(wide * k)} ${f(bow)}Q0 ${f(-bow + (mine ? 12 : 8) * k)} ${f(-wide * k)} ${f(bow)}Z`,
      fill: color,
      filter,
    })
    move(
      lens,
      [
        { opacity: 0, transform: 'scale(.15,.6)' },
        { opacity: 1, transform: 'scale(1)', offset: 0.35 },
        { opacity: 0, transform: 'scale(1.25,.7)' },
      ],
      520,
      0,
    )
  }
}

// One clear, curved pane of energy.
function glass(art: Art) {
  const { mine, dome } = art
  const { wrap, strong } = body(art, mine ? 20 : 14)
  // A second, fainter surface behind the first gives it depth.
  const back = add(wrap, 'path', {
    d: pathOf(dome.curve(-(mine ? 13 : 8.5), true), false),
    fill: 'none',
    stroke: '#d3f1ff',
    'stroke-width': 1.1,
    opacity: 0.8,
  })
  back.setAttribute('stroke-linecap', 'round')
  rim(art, wrap)
  // Two reflections lie along the front, thin at both ends.
  const sheen = add(strong, 'g')
  for (const [from, to, near, far] of [
    [-0.52, -0.14, mine ? -4 : -3, mine ? -10 : -6.5],
    [0.2, 0.4, mine ? -6 : -4, mine ? -9.5 : -6.5],
  ]) {
    const arc = Array.from({ length: 24 }, (_, i) => i / 23)
    add(sheen, 'path', {
      d: between(
        arc.map((k) => dome.at(from + (to - from) * k, near, true)),
        arc.map((k) =>
          dome.at(from + (to - from) * k, near + (far - near) * Math.sin(k * Math.PI), true),
        ),
      ),
      fill: '#ffffff',
    })
  }
  move(sheen, [{ opacity: 0 }, { opacity: 0.95, offset: 0.4 }, { opacity: 0.7 }], 700, 420)
  ripples(art, strong, [330, 800])
  strike(art)
}

// The front is a row of mirrors that catch the light one after another.
function mirror(art: Art) {
  const { mine, dome } = art
  const { wrap } = body(art, mine ? 24 : 16, 0.5)
  const rows: [number, number, number][] = [
    [0, mine ? 17 : 11, 1],
    [mine ? 18.5 : 12, mine ? 34 : 21, 0.5],
  ]
  const rnd = seeded(33)
  rows.forEach(([near, far, strength], row) => {
    const reach: { t: number; s: number }[] = [{ t: -1, s: 0 }]
    for (let i = 1; i <= 400; i++) {
      const t = -1 + i / 200
      const p = dome.at(t)
      const q = dome.at(t - 1 / 200)
      reach.push({ t, s: reach[i - 1].s + Math.hypot(p[0] - q[0], p[1] - q[1]) })
    }
    const whole = reach[400].s
    const n = Math.round(whole / (mine ? 34 : 19)) | 1
    const tOf = (s: number) => reach.find((r) => r.s >= s - 1e-6)?.t ?? 1
    for (let i = 0; i < n; i++) {
      const shift = row === 0 ? 0 : 0.5
      const t0 = tOf((whole * (i + shift)) / n + 0.8)
      const t1 = tOf(Math.min(whole, (whole * (i + 1 + shift)) / n - 0.8))
      if (t1 <= t0) continue
      const quad = [
        dome.at(t0, -near, true),
        dome.at(t1, -near, true),
        dome.at(t1, -far, true),
        dome.at(t0, -far, true),
      ]
      const mx = quad.reduce((k, p) => k + p[0], 0) / 4
      const my = quad.reduce((k, p) => k + p[1], 0) / 4
      const g = add(wrap, 'g', { transform: `translate(${f(mx)} ${f(my)})`, opacity: strength })
      const own = quad.map(([x, y]): Pt => [x - mx, y - my])
      const plate = add(g, 'g')
      add(plate, 'path', {
        d: pathOf(own),
        fill: '#3f97ff',
        'fill-opacity': f(0.35 + rnd() * 0.25),
        stroke: '#dff5ff',
        'stroke-width': 0.9,
        'stroke-linejoin': 'round',
      })
      const flip = i % 2 === 0
      add(plate, 'path', {
        d: pathOf(flip ? [own[0], own[1], own[3]] : [own[0], own[1], own[2]]),
        fill: '#e8f8ff',
        'fill-opacity': f(0.42 + rnd() * 0.3),
      })
      const wait = Math.abs((t0 + t1) / 2) * 420
      move(
        plate,
        [
          { opacity: 0, transform: 'scale(.4)' },
          { opacity: 1, transform: 'scale(1.05)', offset: 0.6 },
          { opacity: 1, transform: 'none' },
        ],
        360,
        60 + wait,
      )
      const glint = add(g, 'path', { d: pathOf(own), fill: '#ffffff' })
      move(glint, [{ opacity: 0 }, { opacity: 0.95, offset: 0.3 }, { opacity: 0 }], 380, 90 + wait)
      const again = add(g, 'path', { d: pathOf(own), fill: '#ffffff' })
      const across = ((t0 + t1) / 2 + 1) / 2
      move(
        again,
        [{ opacity: 0 }, { opacity: 0.8, offset: 0.4 }, { opacity: 0 }],
        260,
        800 + across * 420,
      )
    }
  })
  rim(art, wrap)
  strike(art)
}

// A burst: beams of light shoot out of the front as it goes up, and it hums after.
function flare(art: Art) {
  const { id, root, mine, dome } = art
  const rnd = seeded(58)
  const beams = add(root, 'g', { mask: `url(#${id}f)` })
  const n = mine ? 38 : 24
  for (let i = 0; i < n; i++) {
    const t = -0.86 + (1.72 * (i + 0.2 + rnd() * 0.6)) / n
    const base = dome.at(t)
    const tip = dome.at(t, 1)
    const angle = Math.atan2(tip[1] - base[1], tip[0] - base[0])
    const strength = dome.front(base[1]) ** 1.6
    const long =
      (mine ? 34 : 26) * (0.45 + (i % 3 === 0 ? 0.6 : 0.2) * (0.7 + rnd() * 0.5)) * strength
    const w = (mine ? 3 : 1.8) * (0.6 + rnd() * 0.8)
    const g = add(beams, 'g', {
      transform: `translate(${f(base[0])} ${f(base[1])}) rotate(${f((angle * 180) / Math.PI)})`,
    })
    const beam = add(g, 'g')
    for (const [k, wide, filter] of [
      [1, 2.1, `url(#${id}s)`],
      [0.72, 0.8, ''],
    ] as const) {
      add(beam, 'path', {
        d: `M-2 ${f(-w * wide)}L${f(long * k)} ${f(-w * wide * 1.9)}L${f(long * k)} ${f(w * wide * 1.9)}L-2 ${f(w * wide)}Z`,
        fill: `url(#${id}ray)`,
        ...(filter ? { filter } : {}),
      })
    }
    const wait = 110 + Math.abs(t) * 230 + rnd() * 60
    move(
      beam,
      [
        { opacity: 0, transform: 'scale(.1,1)' },
        { opacity: 1, transform: 'scale(1.15,1)', offset: 0.35 },
        { opacity: 0.85, transform: 'scale(.62,1)', offset: 0.55 },
        { opacity: 1, transform: 'scale(.95,1)', offset: 0.75 },
        { opacity: 0.6, transform: 'scale(.45,1)' },
      ],
      1250,
      wait,
    )
  }
  const { wrap, strong } = body(art, mine ? 26 : 17)
  rim(art, wrap)
  ripples(art, strong, [260, 560, 860])
  strike(art)
}

// The curved pane again, built from six-sided cells that switch on from the front backwards.
function hexes(art: Art) {
  const { id, defs, mine, dome } = art
  const { wrap, inside } = body(art, mine ? 18 : 12, 0.7)
  const clip = add(defs, 'clipPath', { id: `${id}c` })
  add(clip, 'path', { d: inside })
  const cells = add(wrap, 'g', { 'clip-path': `url(#${id}c)` })
  const outline = dome.curve()
  const r = mine ? 11.5 : 7.4
  const across = r * Math.sqrt(3)
  const deep = mine ? 40 : 25
  const [mx, apex] = dome.at(0)
  const six = (size: number) =>
    pathOf(
      [0, 1, 2, 3, 4, 5].map((k): Pt => [
        Math.sin((k * Math.PI) / 3) * size,
        -Math.cos((k * Math.PI) / 3) * size,
      ]),
    )
  for (let j = 0; apex + (j - 0.5) * r * 1.5 < dome.foot; j++) {
    const cols = Math.ceil(dome.a / across) + 1
    for (let i = -cols; i <= cols; i++) {
      const x = mx + (i + (j & 1 ? 0.5 : 0)) * across
      const y = apex + (j + 0.35) * r * 1.5
      const near = Math.min(...outline.map(([px, py]) => Math.hypot(px - x, py - y)))
      const edge = Math.max(0, 1 - near / (deep * (0.45 + 0.75 * dome.front(y))))
      if (edge <= 0) continue
      const g = add(cells, 'g', { transform: `translate(${f(x)} ${f(y)})` })
      const cell = add(g, 'path', {
        d: six(r - 0.8),
        fill: '#58b8ff',
        'fill-opacity': f(0.1 + 0.5 * edge),
        stroke: '#d9f3ff',
        'stroke-width': mine ? 1.2 : 0.9,
        'stroke-opacity': f(0.25 + 0.75 * edge),
      })
      const wait = (Math.hypot(x - mx, y - apex) / Math.hypot(dome.a, dome.b)) * 460
      move(
        cell,
        [
          { opacity: 0, transform: 'scale(.3)' },
          { opacity: 1, transform: 'scale(1.06)', offset: 0.6 },
          { opacity: 1, transform: 'none' },
        ],
        320,
        60 + wait,
      )
      for (const [delay, peak] of [
        [100, 0.95],
        [860, 0.6],
      ]) {
        const flash = add(g, 'path', { d: six(r - 1), fill: '#ffffff' })
        move(
          flash,
          [{ opacity: 0 }, { opacity: peak * edge, offset: 0.3 }, { opacity: 0 }],
          380,
          delay + wait,
        )
      }
    }
  }
  rim(art, wrap)
  strike(art)
}
