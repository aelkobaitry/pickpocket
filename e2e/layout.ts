/// <reference lib="dom" />
import type { Page } from '@playwright/test'

export interface Size {
  name: string
  width: number
  height: number
}

export const PHONE_SIZES: Size[] = [
  { name: '360x740', width: 360, height: 740 },
  { name: '390x844', width: 390, height: 844 },
  { name: 'landscape 844x390', width: 844, height: 390 },
]

export interface AuditArgs {
  width: number
  height: number
  // Each must match at least one visible element.
  required: string[]
  // Every visible match must sit inside the viewport and every box that clips it.
  inView: string[]
  // Boxes that must not cover one another.
  apart: string[]
}

// Runs in the page, so it can't use anything from this module.
function auditPage({ width, height, required, inView, apart }: AuditArgs): string[] {
  const problems: string[] = []
  const doc = document.documentElement

  const describe = (el: Element) => {
    const classes = [...el.classList].slice(0, 2).join('.')
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''
    return `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ''} "${label.slice(0, 32)}"`
  }
  const shown = (el: Element) => {
    if (!el.checkVisibility({ visibilityProperty: true })) return false
    const box = el.getBoundingClientRect()
    return box.width > 1 && box.height > 1
  }
  const round = (n: number) => Math.round(n)
  const place = (box: DOMRect) =>
    `at ${round(box.left)},${round(box.top)} ${round(box.width)}x${round(box.height)}`

  if (doc.scrollWidth > width) problems.push(`scrolls sideways: ${doc.scrollWidth}px > ${width}px`)

  for (const selector of required) {
    if (![...document.querySelectorAll(selector)].some(shown)) problems.push(`missing ${selector}`)
  }

  for (const selector of inView) {
    for (const el of [...document.querySelectorAll(selector)].filter(shown)) {
      let box = el.getBoundingClientRect()
      // Only the join screen and lobby scroll the page, and scrolling to something is fine there.
      if (box.top < 0 || box.bottom > height) {
        window.scrollBy(0, box.top - Math.max(0, (height - box.height) / 2))
        box = el.getBoundingClientRect()
      }
      if (box.left < -1 || box.top < -1 || box.right > width + 1 || box.bottom > height + 1) {
        problems.push(`${selector} ${describe(el)} off screen ${place(box)}`)
        continue
      }
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const style = getComputedStyle(up)
        if (style.display === 'contents') continue
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
        const clip = up.getBoundingClientRect()
        if (
          box.left < clip.left - 1 ||
          box.top < clip.top - 1 ||
          box.right > clip.right + 1 ||
          box.bottom > clip.bottom + 1
        ) {
          problems.push(`${selector} ${describe(el)} ${place(box)} cut off by ${describe(up)}`)
          break
        }
      }
    }
  }

  const solid = apart.flatMap((selector) =>
    [...document.querySelectorAll(selector)].filter(shown).map((el) => ({ selector, el })),
  )
  for (const [i, a] of solid.entries()) {
    for (const b of solid.slice(i + 1)) {
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const p = a.el.getBoundingClientRect()
      const q = b.el.getBoundingClientRect()
      const x = Math.min(p.right, q.right) - Math.max(p.left, q.left)
      const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
      if (x > 1 && y > 1) {
        problems.push(`${describe(a.el)} ${place(p)} overlaps ${describe(b.el)} ${place(q)}`)
      }
    }
  }

  // The longest run of points along a line where a press lands on the control.
  const run = (el: Element, fixed: number, from: number, to: number, across: boolean) => {
    let best = 0
    let mid = Number.NaN
    let start = 0
    let length = 0
    for (let t = Math.floor(from); t <= Math.ceil(to); t++) {
      const hit = across
        ? document.elementFromPoint(t + 0.5, fixed)
        : document.elementFromPoint(fixed, t + 0.5)
      if (hit !== null && el.contains(hit)) {
        if (length === 0) start = t
        length++
        if (length > best) {
          best = length
          mid = start + length / 2
        }
      } else {
        length = 0
      }
    }
    return { length: best, mid }
  }

  const controls = document.querySelectorAll(
    'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"]',
  )
  for (const el of [...controls].filter(shown)) {
    // The preview's own links never appear in the game.
    if (el.closest('.preview-nav')) continue
    // A control in a scrolling list counts once scrolled to; whether the list fits is checked above.
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const box = el.getBoundingClientRect()
    // Room around the box catches a touch target drawn bigger than the control.
    const pad = 24
    let across = run(el, box.top + box.height / 2, box.left - pad, box.right + pad, true)
    let down = { length: 0, mid: Number.NaN }
    if (across.length > 0) {
      down = run(el, across.mid, box.top - pad, box.bottom + pad, false)
      across = run(el, down.mid, box.left - pad, box.right + pad, true)
    }

    let needWidth = 44
    const hand = el.parentElement?.closest('.hand')
    if (hand && el.parentElement === hand) {
      const cards = hand.children.length
      // An 8-card hand (yours, on your turn) leaves each overlapped card about 40px on a 360px
      // phone, and bigger hands overlap further still.
      if (cards === 8) needWidth = 40
      else if (cards > 8) needWidth = 0
    }
    if (across.length < needWidth || down.length < 44) {
      const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      const over = middle && !el.contains(middle) ? `, ${describe(middle)} on top` : ''
      problems.push(
        `small touch target ${describe(el)}: ${across.length}x${down.length} ${place(box)}${over}`,
      )
    }
  }

  return problems
}

export async function audit(
  page: Page,
  size: Size,
  checks: Omit<AuditArgs, 'width' | 'height'>,
): Promise<string[]> {
  const problems = await page.evaluate(auditPage, { ...checks, ...size })
  return problems.map((problem) => `${size.name}: ${problem}`)
}

const TABLE_PARTS = [
  '.table-header',
  '.seat',
  '.pile',
  '.table-status > :not(.visually-hidden)',
  '.play-status > :not(.visually-hidden)',
  '.table-hand > *',
  '.your-seat',
  '.hand:not([data-scroll]) > .card',
  '.hand-detail > .card',
  '.button',
]

export const TABLE_CHECKS = {
  required: ['.table-header', '.pile', '.table-hand > *'],
  inView: TABLE_PARTS,
  apart: ['.table-header', '.seat', '.pile', '.table-status', '.table-hand'],
}
