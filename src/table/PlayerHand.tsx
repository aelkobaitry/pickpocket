import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type {
  CSSProperties,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import type { Card as CardData } from '../game/index.js'
import { Card } from './Card.tsx'
import { Hand } from './Hand.tsx'
import {
  NO_FOCUS,
  dropPick,
  focusCard,
  hoverCard,
  keepCards,
  pickedCard,
  pressCard,
  shownCard,
} from './handFocus.ts'
import type { HandFocus, PressVia } from './handFocus.ts'
import { cardAt, restingCards } from './handHover.ts'
import { insertionIndex, moveCard, shiftOf, stepOf } from './handOrder.ts'
import { cardLabel } from './cardLook.ts'

interface PlayerHandProps {
  cards: readonly CardData[]
  onPlay?: (cardId: string) => void
  // Cards that can answer the open window now; they lift out of the fan and glow.
  ready?: readonly string[]
  // Your whole hand in its new order, after a card is dragged or moved with the keyboard.
  onArrange?: (order: string[]) => void
  // Cards still flying in to your hand; each shows once it lands.
  arriving?: readonly string[]
}

// A mouse or pen press that moves this far is a drag, so a click that wobbles still plays.
const DRAG_PX = 6
// A finger held this long without moving picks the card up; a quick tap still enlarges it.
const HOLD_MS = 350
const HOLD_SLOP_PX = 10
// The click a browser sends after a drag ends must not play the card.
const AFTER_DRAG_MS = 500

interface Press {
  id: string
  pointerId: number
  touch: boolean
  x: number
  y: number
  lastX: number
  lastY: number
  timer?: ReturnType<typeof setTimeout>
}

interface Drag {
  id: string
  pointerId: number
  from: number
  to: number
  startX: number
  startY: number
  dx: number
  dy: number
  // Each card's middle along the row when the drag began, in hand order.
  centers: number[]
  step: number
}

// A double-click or a quick extra tap must not play the same card twice.
const REPLAY_MS = 300

function cardIdOf(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null
  return target.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null
}

export function PlayerHand({
  cards,
  onPlay,
  ready = [],
  onArrange,
  arriving = [],
}: PlayerHandProps) {
  const [focus, setFocusState] = useState(NO_FOCUS)
  // Events in one gesture (pointerdown, focus, click) each see the state the one before left.
  const current = useRef(NO_FOCUS)
  // The last input anywhere on the page: focus from a click shouldn't enlarge a card.
  const lastInput = useRef<PressVia>('key')
  const lastPlay = useRef<{ id: string; at: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const press = useRef<Press | null>(null)
  const [drag, setDragState] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const dragEndedAt = useRef<number | null>(null)
  const refocus = useRef<string | null>(null)
  // The count gives each announcement a fresh node, so the same words are read out again.
  const [announce, setAnnounce] = useState({ text: '', n: 0 })
  const hintId = useId()
  const ids = cards.map((card) => card.id)
  const idsKey = ids.join('\n')
  // A held finger picks the card up from a timer, after the hand may have changed.
  const latestIds = useRef(ids)
  useLayoutEffect(() => {
    latestIds.current = idsKey.split('\n')
  }, [idsKey])
  const shown = shownCard(focus, ids)
  const picked = pickedCard(focus, ids)
  const enlarged = cards.find((card) => card.id === shown)

  function setFocus(next: (focus: HandFocus) => HandFocus) {
    current.current = next(current.current)
    setFocusState(current.current)
  }

  function setDrag(next: Drag | null) {
    dragRef.current = next
    setDragState(next)
  }

  // A drag called off while the pointer is still down must not end as a click on the card.
  function dropDrag() {
    if (!dragRef.current) return
    setDrag(null)
    dragEndedAt.current = performance.now()
  }

  function endPress() {
    if (press.current?.timer !== undefined) clearTimeout(press.current.timer)
    press.current = null
  }

  useEffect(() => {
    // Input outside the hand, such as Cancel, ends a double-click: the next press is meant.
    const onOther = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) lastPlay.current = null
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      lastInput.current = 'key'
      onOther(event)
    }
    const onPointer = (event: PointerEvent) => {
      lastInput.current = event.pointerType === 'mouse' ? 'mouse' : 'touch'
      onOther(event)
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointer, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])

  useEffect(() => {
    const ids = idsKey.split('\n')
    setFocus((f) => keepCards(f, ids))
    // The places measured when the drag began no longer match the cards.
    dropDrag()
  }, [idsKey])

  // Moving a card in the page can drop its focus, so a card moved with the keyboard keeps it.
  useLayoutEffect(() => {
    const id = refocus.current
    refocus.current = null
    if (id === null) return
    const button = root.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`)
    if (button && document.activeElement !== button) button.focus()
  }, [idsKey])

  useEffect(() => () => endPress(), [])

  // Switching apps mid-drag can swallow the pointerup.
  useEffect(() => {
    const onBlur = () => {
      endPress()
      dropDrag()
    }
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [])

  // A held card follows the finger instead of the page scrolling; only a cancelable listener can stop it.
  useEffect(() => {
    const el = root.current
    if (!el) return
    const hold = (event: TouchEvent) => {
      if (dragRef.current && event.cancelable) event.preventDefault()
    }
    el.addEventListener('touchmove', hold, { passive: false })
    return () => el.removeEventListener('touchmove', hold)
  }, [])

  useEffect(() => {
    if (picked === null) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setFocus(dropPick)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [picked])

  function onCardClick(id: string, event: ReactMouseEvent) {
    const ended = dragEndedAt.current
    if (ended !== null && event.timeStamp - ended < AFTER_DRAG_MS) {
      dragEndedAt.current = null
      return
    }
    // A click with no pointer behind it (detail 0) comes from a keyboard or a screen reader.
    let via: PressVia = 'key'
    if (event.detail !== 0) via = lastInput.current === 'mouse' ? 'mouse' : 'touch'
    const result = pressCard(current.current, id, via)
    setFocus(() => result.focus)
    if (!result.play) return
    const last = lastPlay.current
    if (last?.id === id && event.timeStamp - last.at < REPLAY_MS) return
    lastPlay.current = { id, at: event.timeStamp }
    if (!onPlay) return
    // The enlarged card would cover whatever the play opens, such as a target picker.
    setFocus(dropPick)
    onPlay(id)
  }

  // A raised card stays up while the pointer is on it or on the place it rose from.
  function point(event: ReactPointerEvent) {
    if (event.pointerType !== 'mouse' || event.buttons || dragRef.current) return
    const over = cardIdOf(event.target)
    if (over !== null && over === current.current.hovered) return
    const row = root.current?.querySelector<HTMLElement>('.hand')
    const at = row ? cardAt(restingCards(row), event.clientX, event.clientY) : null
    setFocus((f) => hoverCard(f, at ?? over))
  }

  // What a mouse presses is the raised card, even where another shows through the place it left.
  function pressedBy(mouse: boolean, id: string | null): string | null {
    return (mouse ? current.current.hovered : null) ?? id
  }

  function onClick(event: ReactMouseEvent) {
    const mouse = event.detail !== 0 && lastInput.current === 'mouse'
    const id = pressedBy(mouse, cardIdOf(event.target))
    if (id !== null) onCardClick(id, event)
  }

  function canArrange(): boolean {
    return onArrange !== undefined && ids.length > 1
  }

  function beginDrag(p: Press) {
    const from = latestIds.current.indexOf(p.id)
    const el = root.current
    if (from < 0 || !el) return
    const buttons = [...el.querySelectorAll<HTMLElement>('.hand > [data-card-id]')]
    const centers = buttons.map((b) => b.offsetLeft + b.offsetWidth / 2)
    if (centers.length !== latestIds.current.length) return
    const dx = p.lastX - p.x
    setDrag({
      id: p.id,
      pointerId: p.pointerId,
      from,
      to: insertionIndex(centers, from, centers[from] + dx),
      startX: p.x,
      startY: p.y,
      dx,
      dy: p.lastY - p.y,
      centers,
      step: stepOf(centers),
    })
    setFocus((f) => hoverCard(dropPick(f), null))
    try {
      // On the row, not the whole hand, so the row stays hovered and fanned out while dragging.
      el.querySelector('.hand')?.setPointerCapture(p.pointerId)
    } catch {
      // The pointer is already gone; its pointerup or pointercancel ends the drag.
    }
  }

  function onPointerDown(event: ReactPointerEvent) {
    endPress()
    dragEndedAt.current = null
    if (!canArrange() || dragRef.current || !event.isPrimary) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const id = pressedBy(event.pointerType === 'mouse', cardIdOf(event.target))
    if (id === null) return
    const p: Press = {
      id,
      pointerId: event.pointerId,
      touch: event.pointerType === 'touch',
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
    }
    if (p.touch) {
      p.timer = setTimeout(() => {
        if (press.current !== p) return
        press.current = null
        beginDrag(p)
      }, HOLD_MS)
    }
    press.current = p
  }

  function onPointerMove(event: ReactPointerEvent) {
    point(event)
    const d = dragRef.current
    // A mouse released outside the window, with capture lost, never sends its pointerup here.
    const released = event.pointerType === 'mouse' && event.buttons === 0
    if (d && event.pointerId === d.pointerId) {
      if (released) {
        dropDrag()
        return
      }
      const dx = event.clientX - d.startX
      const to = insertionIndex(d.centers, d.from, d.centers[d.from] + dx)
      setDrag({ ...d, dx, dy: event.clientY - d.startY, to })
      return
    }
    const p = press.current
    if (!p || event.pointerId !== p.pointerId) return
    if (released) {
      endPress()
      return
    }
    p.lastX = event.clientX
    p.lastY = event.clientY
    const moved = Math.hypot(p.lastX - p.x, p.lastY - p.y)
    if (p.touch) {
      if (moved > HOLD_SLOP_PX) endPress()
    } else if (moved > DRAG_PX) {
      endPress()
      beginDrag(p)
    }
  }

  function onPointerUp(event: ReactPointerEvent) {
    const d = dragRef.current
    if (!d || event.pointerId !== d.pointerId) {
      endPress()
      return
    }
    setDrag(null)
    dragEndedAt.current = event.timeStamp
    // The places were measured on a hand that has changed since.
    if (ids[d.from] !== d.id) return
    if (d.to !== d.from) onArrange?.(moveCard(ids, d.from, d.to))
  }

  function onPointerCancel(event: ReactPointerEvent) {
    endPress()
    if (dragRef.current?.pointerId === event.pointerId) dropDrag()
  }

  function onLostPointerCapture(event: ReactPointerEvent) {
    // A touch's implicit capture on the card moves to the row when the drag begins; only the
    // row losing it means the drag is over.
    const row = root.current?.querySelector('.hand')
    if (event.target === row && dragRef.current?.pointerId === event.pointerId) dropDrag()
  }

  function moveBy(id: string, by: number) {
    const from = ids.indexOf(id)
    const to = from + by
    if (from < 0 || to < 0 || to >= ids.length || !onArrange) return
    refocus.current = id
    onArrange(moveCard(ids, from, to))
    const card = cards[from]
    setAnnounce((a) => ({
      text: `${cardLabel(card.kind)} moved to place ${to + 1} of ${ids.length}.`,
      n: a.n + 1,
    }))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      dropDrag()
      setFocus(dropPick)
    }
    // Holding Enter would repeat the click: pick, then play.
    if (event.key === 'Enter' && event.repeat) event.preventDefault()
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const id = cardIdOf(event.target)
      if (id === null) return
      // Alt with an arrow is Back or Forward in some browsers, even when the card can't move.
      event.preventDefault()
      if (!canArrange()) return
      moveBy(id, event.key === 'ArrowLeft' ? -1 : 1)
    }
  }

  return (
    <div
      className="player-hand"
      ref={root}
      onClick={onClick}
      onPointerOver={point}
      onPointerLeave={() => setFocus((f) => hoverCard(f, null))}
      onFocus={(event) => {
        if (lastInput.current === 'key') setFocus((f) => focusCard(f, cardIdOf(event.target)))
      }}
      onBlur={() => setFocus((f) => focusCard(f, null))}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostPointerCapture}
      onContextMenu={(event) => {
        // A long press would open the phone's menu over the card being picked up.
        if (press.current?.touch || dragRef.current) event.preventDefault()
      }}
    >
      {enlarged && !drag && (
        <div className="hand-detail" aria-hidden="true" data-card-kind={enlarged.kind}>
          <Card kind={enlarged.kind} art={enlarged.art} size="large" />
        </div>
      )}
      <Hand dragging={drag !== null} describedBy={onArrange ? hintId : undefined}>
        {cards.map((card, i) => (
          <Card
            key={card.id}
            cardId={card.id}
            kind={card.kind}
            art={card.art}
            selected={picked === card.id}
            ready={ready.includes(card.id)}
            className={
              drag?.id === card.id
                ? 'card-dragging'
                : arriving.includes(card.id)
                  ? 'card-arriving'
                  : !drag && focus.hovered === card.id
                    ? 'card-raised'
                    : undefined
            }
            style={cardStyle(i, drag)}
            interactive
          />
        ))}
      </Hand>
      {onArrange && (
        <span id={hintId} className="visually-hidden">
          {ARRANGE_HINT}
        </span>
      )}
      <span className="visually-hidden" aria-live="polite">
        {announce.text && <span key={announce.n}>{announce.text}</span>}
      </span>
    </div>
  )
}

const ARRANGE_HINT = 'Drag a card, or press Alt with an arrow key, to move it in your hand.'

// While a card is dragged it follows the pointer, and the cards it passes slide over to open a gap.
function cardStyle(i: number, drag: Drag | null): CSSProperties {
  if (!drag) return { '--i': i } as CSSProperties
  if (i === drag.from) {
    return {
      '--i': drag.to,
      '--drag-x': `${drag.dx}px`,
      '--drag-y': `${drag.dy}px`,
    } as CSSProperties
  }
  const shift = shiftOf(i, drag.from, drag.to)
  return { '--i': i + shift, '--shift': `${shift * drag.step}px` } as CSSProperties
}
