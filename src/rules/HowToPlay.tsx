import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, MouseEvent, PointerEvent, Ref } from 'react'
import {
  BOOK_CLOSE_MS,
  BOOK_OPEN_MS,
  BOOK_RISE_MS,
  COVER_EASE,
  EASE_OUT,
  PAGE_EASE,
  PAGE_TURN_MS,
  QUICK_MS,
} from '../motion/tokens.ts'
import { prefersReducedMotion, useReducedMotion } from '../motion/useReducedMotion.ts'
import { BOOK_BLOCKS, blocksView, headingPages, runningHead } from './bookContent.tsx'
import {
  bookShape,
  canTurn,
  openingFor,
  pageCount,
  pageSize,
  paginate,
  shownPages,
  turnStep,
} from './bookLayout.ts'
import type { BookShape, PageSize, Pages } from './bookLayout.ts'

export function HowToPlayButton({
  ref,
  onOpen,
}: {
  ref: Ref<HTMLButtonElement>
  onOpen: () => void
}) {
  return (
    <button
      ref={ref}
      type="button"
      className="button button-small rules-open"
      aria-haspopup="dialog"
      onClick={onOpen}
    >
      How to play
    </button>
  )
}

type Phase = 'opening' | 'open' | 'closing'
type Dir = 1 | -1

interface View {
  // See shownPages: the right page of a spread, or the one page on a phone.
  at: number
  turn: Dir | null
  // The first block on the first page showing, so a reflow keeps the reader's place.
  anchor: number
}

interface Shape {
  shape: BookShape
  // A phone on its side, with Back and Next beside the page rather than under it.
  side: boolean
}

// Before measuring, every section starts a page and nothing else breaks one.
const UNMEASURED: Pages = paginate(
  BOOK_BLOCKS.map(({ breakBefore, keepWithNext }) => ({
    top: 0,
    bottom: 0,
    breakBefore,
    keepWithNext,
  })),
  0,
)

const ALL_BLOCKS = BOOK_BLOCKS.map((_, i) => i)
const SWIPE_PX = 40

const canAnimate = () =>
  typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'

function screenShape(): Shape {
  const width = window.innerWidth
  const height = window.innerHeight
  const shape = bookShape(width, height)
  return { shape, side: shape === 'single' && width > height }
}

function anchorOf(pages: Pages, shape: BookShape, at: number): number {
  const total = pages.blocks.length
  const real = shownPages(shape, at).find((i) => i >= 0 && i < total)
  return real === undefined ? 0 : pages.blocks[real][0]
}

const sameRuns = (a: Pages, b: Pages) =>
  JSON.stringify([a.blocks, a.tall]) === JSON.stringify([b.blocks, b.tall])

const ShieldMark = () => (
  <svg viewBox="0 0 60 60" aria-hidden="true">
    <path
      d="M30 4 8 12v16c0 13 9 24 22 28 13-4 22-15 22-28V12z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
    />
    <circle cx="30" cy="26" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M30 33v10" stroke="currentColor" strokeWidth="2.5" />
  </svg>
)

export function HowToPlayDialog({ onClose }: { onClose: () => void }) {
  const reduced = useReducedMotion()
  const [phase, setPhase] = useState<Phase>(() =>
    canAnimate() && !prefersReducedMotion() ? 'opening' : 'open',
  )
  const [{ shape, side }, setShape] = useState(screenShape)
  const [resized, setResized] = useState(0)
  const [fontsLoaded, setFontsLoaded] = useState(0)
  const [size, setSize] = useState<PageSize | null>(null)
  const [pages, setPages] = useState(UNMEASURED)
  const [view, setView] = useState<View>({ at: 0, turn: null, anchor: 0 })
  const [fades, setFades] = useState(0)

  const veil = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const book = useRef<HTMLDivElement>(null)
  const cover = useRef<HTMLDivElement>(null)
  const leaf = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const pressedBackdrop = useRef(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const pending = useRef<Dir | null>(null)
  const closing = useRef(false)

  const moves = canAnimate() && !reduced
  const total = pages.blocks.length
  const headings = useMemo(() => headingPages(pages.blocks), [pages])

  // Handlers and finished animations read the latest render through this.
  const live = useRef({ phase, view, pages, shape, moves, onClose })
  useLayoutEffect(() => {
    live.current = { phase, view, pages, shape, moves, onClose }
  })

  function go(dir: Dir) {
    const now = live.current
    if (now.phase === 'closing') return
    if (now.phase === 'opening' || now.view.turn !== null) {
      pending.current = dir
      return
    }
    if (!canTurn(now.view.at, now.pages.blocks.length, dir)) return
    if (now.moves) {
      setView({ ...now.view, turn: dir })
      return
    }
    const at = now.view.at + dir * turnStep(now.shape)
    setView({ at, turn: null, anchor: anchorOf(now.pages, now.shape, at) })
    setFades((n) => n + 1)
  }

  function requestClose() {
    if (closing.current) return
    closing.current = true
    setPhase('closing')
    const shut = () => live.current.onClose()
    if (!canAnimate() || !book.current) return shut()
    veil.current?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: BOOK_CLOSE_MS,
      fill: 'forwards',
    })
    const sink = book.current.animate(
      prefersReducedMotion()
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: 'none' },
            { opacity: 0, transform: 'translateY(20%) scale(0.9)' },
          ],
      { duration: BOOK_CLOSE_MS, easing: 'ease-in', fill: 'forwards' },
    )
    sink.finished.then(shut, shut)
  }

  const actions = useRef({ go, requestClose })
  useLayoutEffect(() => {
    actions.current = { go, requestClose }
  })

  useEffect(() => {
    book.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        actions.current.requestClose()
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        actions.current.go(event.key === 'ArrowRight' ? 1 : -1)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    const onResize = () => {
      setShape((was) => {
        const next = screenShape()
        return next.shape === was.shape && next.side === was.side ? was : next
      })
      setResized((n) => n + 1)
    }
    window.addEventListener('resize', onResize)
    // The book's typeface arrives after the first measure and changes every line's length.
    const fonts = document.fonts as FontFaceSet | undefined
    const onFonts = () => setFontsLoaded((n) => n + 1)
    fonts?.addEventListener('loadingdone', onFonts)
    void fonts?.ready.then(onFonts)
    return () => {
      window.removeEventListener('resize', onResize)
      fonts?.removeEventListener('loadingdone', onFonts)
    }
  }, [])

  // The pages fill the room the controls leave.
  useLayoutEffect(() => {
    const box = stage.current?.getBoundingClientRect()
    if (!box) return
    const next = pageSize(shape, box.width, box.height)
    setSize((was) => (was && was.pw === next.pw && was.ph === next.ph ? was : next))
  }, [shape, side, resized])

  // Lays every block out once in a hidden page of the same size, then cuts the run into pages.
  useLayoutEffect(() => {
    const root = measure.current
    const text = root?.querySelector<HTMLElement>('.book-text')
    if (!root || !text) return
    const items = BOOK_BLOCKS.map(({ breakBefore, keepWithNext }, i) => {
      const box = root.querySelector(`[data-block="${i}"]`)?.getBoundingClientRect()
      return { top: box?.top ?? 0, bottom: box?.bottom ?? 0, breakBefore, keepWithNext }
    })
    const next = paginate(items, text.clientHeight)
    const kept = sameRuns(live.current.pages, next) ? live.current.pages : next
    setPages(kept)
    // Open at the page that now holds the reader's place.
    setView((was) => {
      const page = Math.max(
        0,
        kept.blocks.findIndex((run) => run.includes(was.anchor)),
      )
      const at = openingFor(shape, page)
      return at === was.at ? was : { ...was, at, turn: null }
    })
  }, [size, shape, fontsLoaded, headings])

  // Runs once, on mount: the book rises and its cover swings open.
  useLayoutEffect(() => {
    if (!canAnimate()) return
    if (live.current.phase !== 'opening') {
      veil.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: QUICK_MS })
      book.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: QUICK_MS })
      return
    }
    const rising = book.current
    const swinging = cover.current
    if (!rising || !swinging) return
    let alive = true
    let swing: Animation | null = null
    veil.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: BOOK_RISE_MS })
    const rise = rising.animate(
      [
        { transform: 'translateY(40%) scale(0.6) rotateX(18deg)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: BOOK_RISE_MS, easing: EASE_OUT },
    )
    const single = live.current.shape === 'single'
    rise.finished
      .then(() => {
        if (!alive) return
        // On a phone the cover swings off past the page's left edge, so it fades as it goes.
        swing = swinging.animate(
          single
            ? [
                { transform: 'rotateY(0deg)', opacity: 1 },
                { transform: 'rotateY(-150deg)', opacity: 1, offset: 0.8 },
                { transform: 'rotateY(-180deg)', opacity: 0 },
              ]
            : [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }],
          { duration: BOOK_OPEN_MS, easing: COVER_EASE, fill: 'forwards' },
        )
        return swing.finished
      })
      .then(() => {
        if (alive) setPhase((was) => (was === 'opening' ? 'open' : was))
      })
      .catch(() => {})
    return () => {
      alive = false
      rise.cancel()
      swing?.cancel()
    }
  }, [])

  useLayoutEffect(() => {
    const dir = view.turn
    const turning = leaf.current
    if (dir === null || !turning) return
    const [from, to] = dir > 0 ? [0, -180] : [-180, 0]
    const swing = turning.animate(
      [
        { transform: `rotateY(${from}deg) translateZ(0px)` },
        { transform: 'rotateY(-90deg) translateZ(14px)', offset: 0.5 },
        { transform: `rotateY(${to}deg) translateZ(0px)` },
      ],
      { duration: PAGE_TURN_MS, easing: PAGE_EASE, fill: 'forwards' },
    )
    shade.current?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], {
      duration: PAGE_TURN_MS,
      easing: PAGE_EASE,
    })
    let alive = true
    swing.finished.then(
      () => {
        if (!alive) return
        setView((was) => {
          const now = live.current
          const at = was.at + dir * turnStep(now.shape)
          return { at, turn: null, anchor: anchorOf(now.pages, now.shape, at) }
        })
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [view.turn])

  useLayoutEffect(() => {
    if (fades === 0 || !canAnimate()) return
    for (const page of book.current?.querySelectorAll('.book-slot') ?? []) {
      page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: QUICK_MS, easing: EASE_OUT })
    }
  }, [fades])

  // A turn asked for while another ran, or while the cover opened, follows it.
  useEffect(() => {
    if (view.turn !== null || phase !== 'open' || pending.current === null) return
    const dir = pending.current
    pending.current = null
    actions.current.go(dir)
  }, [view.turn, phase])

  function pageView(index: number, className: string, key?: string) {
    const classes = `book-page ${className}`
    if (index < 0) return <div key={key} className={`${classes} book-endpaper`} />
    if (index >= total) {
      return (
        <div key={key} className={`${classes} book-blank`}>
          <span className="book-finis" aria-hidden="true">
            ❧
          </span>
        </div>
      )
    }
    const run = pages.blocks[index]
    const head = runningHead(run)
    return (
      <div key={key} className={classes} data-page={index + 1}>
        {head && (
          <span className="book-head" aria-hidden="true">
            {head}
          </span>
        )}
        <div className="book-text" {...(pages.tall[index] ? { 'data-tall': '', tabIndex: 0 } : {})}>
          {blocksView(run, { headings })}
        </div>
        <span className="book-folio" aria-hidden="true">
          {index + 1}
        </span>
      </div>
    )
  }

  const { at, turn } = view
  // The pages lying flat, and while a page turns, its two faces.
  let slots: [number, 'left' | 'right'][]
  let faces: [number, number | null] | null = null
  if (shape === 'spread') {
    if (turn === 1) {
      slots = [
        [at - 1, 'left'],
        [at + 2, 'right'],
      ]
      faces = [at, at + 1]
    } else if (turn === -1) {
      slots = [
        [at - 3, 'left'],
        [at, 'right'],
      ]
      faces = [at - 2, at - 1]
    } else {
      slots = [
        [at - 1, 'left'],
        [at, 'right'],
      ]
    }
  } else {
    slots = [[turn === 1 ? at + 1 : at, 'right']]
    if (turn !== null) faces = [turn === 1 ? at : at - 1, null]
  }

  const vars = size
    ? ({ '--pw': `${size.pw}px`, '--ph': `${size.ph}px` } as CSSProperties)
    : undefined

  function tap(event: MouseEvent<HTMLDivElement>) {
    if (swiped.current) {
      swiped.current = false
      return
    }
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width === 0) return
    const x = (event.clientX - box.left) / box.width
    if (x > 0.75) go(1)
    else if (x < 0.25) go(-1)
  }

  function swipeEnd(event: PointerEvent<HTMLDivElement>) {
    const start = swipe.current
    swipe.current = null
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return
    swiped.current = true
    go(dx < 0 ? 1 : -1)
  }

  return (
    <div
      className="book-viewer"
      data-shape={shape}
      data-phase={phase}
      {...(side ? { 'data-side': '' } : {})}
      style={vars}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // A press that starts on the book and ends outside it is not a tap outside.
        if (event.target === event.currentTarget && pressedBackdrop.current) requestClose()
      }}
    >
      <div ref={veil} className="book-veil" />
      <section className="book-dialog" role="dialog" aria-modal="true" aria-labelledby="book-title">
        <h2 id="book-title" className="visually-hidden">
          How to play
        </h2>
        <button type="button" className="book-close" aria-label="Close" onClick={requestClose}>
          <span aria-hidden="true">✕</span>
        </button>
        <div ref={stage} className="book-stage">
          <div
            ref={book}
            className="book"
            role="group"
            aria-label="Rule book"
            aria-busy={turn !== null || phase === 'opening'}
            tabIndex={-1}
            data-turning={turn === null ? undefined : ''}
            onClick={tap}
            onPointerDown={(event) => {
              swipe.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerUp={swipeEnd}
            onPointerCancel={() => {
              swipe.current = null
            }}
          >
            <div className="book-under" aria-hidden="true" />
            {slots.map(([index, slot]) => pageView(index, `book-slot book-${slot}`, `p${index}`))}
            {faces && (
              <div
                ref={leaf}
                className="book-leaf"
                aria-hidden="true"
                inert
                style={{ transform: `rotateY(${turn === -1 ? -180 : 0}deg)` }}
              >
                {pageView(faces[0], 'book-front book-right')}
                {faces[1] === null ? (
                  <div className="book-page book-back book-left book-blank" />
                ) : (
                  pageView(faces[1], 'book-back book-left')
                )}
                <div ref={shade} className="book-shade" />
              </div>
            )}
            {phase === 'opening' && (
              <div ref={cover} className="book-cover" aria-hidden="true">
                <div className="book-cover-out">
                  <ShieldMark />
                  <b>Pickpocket</b>
                  <i>Being the rules of the thieves’ table</i>
                </div>
                <div className="book-cover-in" />
              </div>
            )}
          </div>
        </div>
        <div className="book-bar">
          <button
            type="button"
            className="book-turn book-back"
            aria-disabled={!canTurn(at, total, -1)}
            onClick={() => go(-1)}
          >
            <span aria-hidden="true">‹</span>
            <span className="book-turn-word">Back</span>
          </button>
          <span className="book-count" aria-live="polite">
            <span className="visually-hidden">Page </span>
            {pageCount(shape, at, total)}
          </span>
          <button
            type="button"
            className="book-turn book-next"
            aria-disabled={!canTurn(at, total, 1)}
            onClick={() => go(1)}
          >
            <span className="book-turn-word">Next</span>
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </section>
      <div ref={measure} className="book-measure" aria-hidden="true" inert>
        <div className="book-page">
          <div className="book-text">{blocksView(ALL_BLOCKS, { headings, measuring: true })}</div>
        </div>
      </div>
    </div>
  )
}
