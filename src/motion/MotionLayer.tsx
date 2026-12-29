import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import type { Card as CardData, PlayerView } from '../game/index.js'
import { Card } from '../table/Card.tsx'
import { cardLook } from '../table/cardLook.ts'
import { MotionQueue } from './queue.ts'
import { ForceField } from './ForceField.tsx'
import { fieldOver } from './field.ts'
import type { Field } from './field.ts'
import { centerPlace, handPlaces, lostPlaces, placeOf } from './places.ts'
import type { Place } from './places.ts'
import {
  NOTHING_HELD,
  addHeld,
  continues,
  dealSteps,
  flightsOf,
  heldBy,
  motionSteps,
  sameHeld,
} from './steps.ts'
import type { Flight, Held, MotionStep } from './steps.ts'
import { prefersReducedMotion } from './useReducedMotion.ts'
import {
  BANNER_LEAD_MS,
  BANNER_MS,
  BURST_MS,
  DEAL_GAP_MS,
  DEAL_MOST_MS,
  DEAL_MS,
  FIELD_LEAD_MS,
  FIELD_MS,
  LAND_MS,
  LIFT_MS,
  LOST_MORE_MS,
  LOST_MOST_MS,
  LOST_SHOW_MS,
  MOVE_MS,
  SHOW_MS,
  STAGGER_MS,
} from './tokens.ts'
import { fadeFrames, flipFrames, lostFrames, playFrames, travelFrames } from './frames.ts'

interface MotionLayerProps {
  game: PlayerView
  // A window or a pick waits for your answer, which nothing may cover.
  asked?: boolean
  // Deals the first cards as the table shows.
  opening?: boolean
  // Holds the table the cards fly over.
  scope: RefObject<HTMLElement | null>
  // What the table should hold back until the cards on their way land.
  onHeld: (held: Held) => void
  // Whether steps are still to play, so the result of a game can wait for its last cards.
  onMoving?: (moving: boolean) => void
}

interface Sprite {
  key: string
  card: CardData | null
  // Starts as a back and turns face up this far through, or the other way round.
  flipAt?: number
  faceDown?: true
  base: { w: number; h: number }
  frames: Keyframe[]
  duration: number
  delay: number
  flight: Flight
  // When a card shown to be read starts to leave.
  leavesAt?: number
  // A legendary card catches the light as it reaches the middle: when, and at what speed.
  gleam?: { at: number; speed: number }
}

interface Scene {
  sprites: Sprite[]
  bursts: { key: string; x: number; y: number }[]
  burstMs: number
}

interface Banner {
  key: number
  text: string
  x: number
  y: number
}

interface Shown {
  key: string
  seat: string
  field: Field
}

const canAnimate = () =>
  typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'

// Temporary cards that fly over the table between two views, so everyone can follow each move.
// It never takes a press and never holds up the game; the table under it always has the truth.
export function MotionLayer({
  game,
  asked = false,
  opening = false,
  scope,
  onHeld,
  onMoving,
}: MotionLayerProps) {
  const [scene, setScene] = useState<Scene | null>(null)
  const [banner, setBanner] = useState<Banner | null>(null)
  const [fields, setFields] = useState<Shown[]>([])
  const nodes = useRef(new Map<string, HTMLElement>())
  const shown = useRef<(() => void) | null>(null)
  const running = useRef(new Set<Animation>())
  // How to send on each card that stopped to be read.
  const reading = useRef(new Map<Animation, () => void>())
  const held = useRef<Held>(NOTHING_HELD)
  const last = useRef<PlayerView | null>(null)
  // Where your cards sat in your hand, so one you play or give lifts from its place.
  const seen = useRef(new Map<string, Place>())
  const departed = useRef(new Map<string, Place>())
  const report = useRef(onHeld)
  const reportMoving = useRef(onMoving)
  const youRef = useRef(game.you)
  const askedRef = useRef(asked)
  const openingRef = useRef(opening)
  useLayoutEffect(() => {
    report.current = onHeld
    reportMoving.current = onMoving
    youRef.current = game.you
    askedRef.current = asked
  })

  const queue = useRef<MotionQueue | null>(null)
  // Made here rather than in render, and dropped with everything in flight when the table goes.
  useLayoutEffect(() => {
    let counter = 0
    // Bumped by every flush, so a step cut short doesn't clear a scene that came after it.
    let generation = 0
    const setHeld = (next: Held) => {
      held.current = next
      report.current(next)
    }
    const land = (flight: Flight) => {
      const next = addHeld({ ...held.current }, flight, youRef.current, -1)
      if (!sameHeld(next, held.current)) setHeld(next)
    }
    const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
    let bannerTimer: ReturnType<typeof setTimeout> | undefined
    const fieldTimers = new Set<ReturnType<typeof setTimeout>>()
    const fly = (sprite: Sprite): Promise<void> => {
      const el = nodes.current.get(sprite.key)
      if (!el) {
        land(sprite.flight)
        return Promise.resolve()
      }
      const timing: KeyframeAnimationOptions = {
        duration: sprite.duration,
        delay: sprite.delay,
        fill: 'both',
      }
      const animations = [el.animate(sprite.frames, timing)]
      if (sprite.flipAt !== undefined) {
        const flip = flipFrames(sprite.flipAt, sprite.leavesAt && sprite.leavesAt / sprite.duration)
        const turner = el.querySelector('.motion-flip')
        const back = el.querySelector('.motion-back')
        const face = el.querySelector('.motion-face')
        if (turner) animations.push(turner.animate(flip.turn, timing))
        const [first, second] = sprite.faceDown ? [face, back] : [back, face]
        if (first) animations.push(first.animate(flip.back, timing))
        if (second) animations.push(second.animate(flip.face, timing))
      }
      for (const animation of animations) {
        running.current.add(animation)
        const { leavesAt } = sprite
        if (leavesAt === undefined) continue
        reading.current.set(animation, () => {
          if (Number(animation.currentTime) < leavesAt) animation.currentTime = leavesAt
        })
      }
      return animations[0].finished.then(
        () => {
          for (const animation of animations) {
            running.current.delete(animation)
            reading.current.delete(animation)
          }
          land(sprite.flight)
        },
        () => {},
      )
    }
    const made = new MotionQueue({
      wait,
      async play(step: MotionStep, speed: number) {
        const root = scope.current
        if (step.kind === 'banner') {
          const at = root ? centerPlace(root) : null
          setBanner({
            key: ++counter,
            text: step.text,
            x: at?.x ?? window.innerWidth / 2,
            y: at?.y ?? window.innerHeight / 2,
          })
          clearTimeout(bannerTimer)
          bannerTimer = setTimeout(() => setBanner(null), BANNER_MS)
          await wait(prefersReducedMotion() ? BANNER_MS : BANNER_LEAD_MS / speed)
          return
        }
        if (step.kind === 'field') {
          const up = step.seats.flatMap((seat): Shown[] => {
            const field = root && fieldOver(root, seat, youRef.current)
            return field ? [{ key: String(++counter), seat, field }] : []
          })
          if (up.length === 0) return
          setFields((now) => [...now, ...up])
          const timer = setTimeout(() => {
            fieldTimers.delete(timer)
            setFields((now) => now.filter((shown) => !up.includes(shown)))
          }, FIELD_MS)
          fieldTimers.add(timer)
          await wait(FIELD_LEAD_MS / speed)
          return
        }
        const still = prefersReducedMotion()
        const flights = flightsOf(step)
        const none = still && !flights.some((flight) => flight.lost)
        if (!root || !canAnimate() || document.hidden || none) {
          flights.forEach(land)
          return
        }
        const built = buildScene(
          root,
          step,
          { speed, still, brief: askedRef.current },
          youRef.current,
          departed.current,
          () => String(++counter),
        )
        for (const flight of built.skipped) land(flight)
        const { scene } = built
        if (scene.sprites.length === 0 && scene.bursts.length === 0) return
        const mine = generation
        await new Promise<void>((done) => {
          shown.current = done
          setScene(scene)
        })
        if (mine !== generation) return
        // A burst outlasts the cards landing on the pile, so the scene stays until it fades.
        await Promise.all([
          Promise.allSettled(scene.sprites.map(fly)),
          scene.bursts.length > 0 ? wait(scene.burstMs) : null,
        ])
        if (mine === generation) setScene(null)
      },
      flushed() {
        generation++
        for (const animation of running.current) animation.cancel()
        running.current.clear()
        reading.current.clear()
        departed.current.clear()
        clearTimeout(bannerTimer)
        fieldTimers.forEach(clearTimeout)
        fieldTimers.clear()
        shown.current?.()
        shown.current = null
        setScene(null)
        setBanner(null)
        setFields([])
        setHeld(NOTHING_HELD)
        reportMoving.current?.(false)
      },
      idle() {
        departed.current.clear()
        setHeld(NOTHING_HELD)
        reportMoving.current?.(false)
      },
    })
    queue.current = made
    return () => {
      made.flush()
      queue.current = null
      last.current = null
    }
  }, [scope])

  useLayoutEffect(() => {
    shown.current?.()
    shown.current = null
  }, [scene])

  useLayoutEffect(() => {
    const root = scope.current
    const prev = last.current
    last.current = game
    // Another game, or another seat's view: whatever was still flying belongs to the old table.
    if (prev && (prev.you !== game.you || !continues(prev, game))) queue.current?.flush()
    // A hidden tab would only replay stale moves on return; the table already shows the truth.
    else if (prev && prev !== game && document.hidden) queue.current?.flush()
    else if (prev !== game && (prev || (openingRef.current && !document.hidden))) {
      const steps = prev ? motionSteps(prev, game) : dealSteps(game)
      const playable = prefersReducedMotion() ? steps.flatMap(stillStep) : steps
      if (playable.length > 0) {
        for (const flight of playable.flatMap(flightsOf)) {
          const place = flight.fromCard ? seen.current.get(flight.fromCard) : undefined
          if (place) departed.current.set(flight.fromCard!, place)
        }
        const adding = heldBy(playable, game.you)
        const now = held.current
        const merged: Held = {
          seats: { ...now.seats },
          hand: [...now.hand, ...adding.hand],
          discard: [...now.discard, ...adding.discard],
          front: [...now.front, ...adding.front],
          deck: now.deck + adding.deck,
        }
        for (const [seat, n] of Object.entries(adding.seats)) {
          merged.seats[seat] = (merged.seats[seat] ?? 0) + n
        }
        held.current = merged
        report.current(merged)
        reportMoving.current?.(true)
        // As the table first shows, its ref is not set until this commit is over.
        if (prev) queue.current?.push(playable)
        else {
          const first = queue.current
          queueMicrotask(() => {
            if (queue.current === first) first?.push(playable)
          })
        }
      }
    }
    if (prev && !queue.current?.busy) reportMoving.current?.(false)
    if (root) seen.current = handPlaces(root)
  }, [game, scope])

  // Cards still being read when you are asked something leave at once.
  useLayoutEffect(() => {
    if (asked) reading.current.forEach((leave) => leave())
  }, [asked])

  // A card you press is about to leave your hand, so its place is read just before.
  useEffect(() => {
    const root = scope.current
    if (!root) return
    const read = () => {
      seen.current = handPlaces(root)
    }
    root.addEventListener('pointerdown', read, true)
    root.addEventListener('keydown', read, true)
    const hide = () => {
      if (document.hidden) queue.current?.flush()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      root.removeEventListener('pointerdown', read, true)
      root.removeEventListener('keydown', read, true)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [scope])

  return (
    <div className="motion-layer" aria-hidden="true" inert style={{ pointerEvents: 'none' }}>
      {scene?.bursts.map((burst) => (
        <span
          key={burst.key}
          className="motion-burst"
          style={{ left: burst.x, top: burst.y, animationDuration: `${scene?.burstMs ?? 0}ms` }}
        />
      ))}
      {fields.map(({ key, seat, field }) => (
        <ForceField key={key} seat={seat} field={field} />
      ))}
      {scene?.sprites.map((sprite) => (
        <div
          key={sprite.key}
          ref={(el) => {
            if (el) nodes.current.set(sprite.key, el)
            else nodes.current.delete(sprite.key)
          }}
          className={sprite.flight.lost ? 'motion-card motion-lost' : 'motion-card'}
          style={{
            width: sprite.base.w,
            height: sprite.base.h,
            transform: sprite.frames[0].transform as string,
          }}
        >
          <div className="motion-flip" style={sprite.gleam && gleamTime(sprite.gleam)}>
            {sprite.gleam && <span className="motion-halo" />}
            {sprite.card === null || sprite.flipAt !== undefined ? (
              <Card size="large" className="motion-back" style={cardWidth(sprite.base.w)} />
            ) : null}
            {sprite.card && (
              <Card
                kind={sprite.card.kind}
                art={sprite.card.art}
                className="motion-face"
                style={cardWidth(sprite.base.w)}
              />
            )}
            {sprite.gleam && (
              <span className="motion-gleam">
                <i />
              </span>
            )}
          </div>
        </div>
      ))}
      {banner && (
        <div
          key={banner.key}
          className="motion-banner"
          style={{ left: banner.x, top: banner.y } as CSSProperties}
        >
          {banner.text}
        </div>
      )}
    </div>
  )
}

// What still shows when motion is reduced: nothing travels, but you see what was taken from you.
function stillStep(step: MotionStep): MotionStep[] {
  if (step.kind === 'banner' || step.kind === 'field') return [step]
  const flights = flightsOf(step).filter((flight) => flight.lost)
  return flights.length > 0 ? [{ kind: 'move', flights }] : []
}

const gleamTime = ({ at, speed }: { at: number; speed: number }) =>
  ({ '--gleam-at': `${at}ms`, '--gleam-speed': speed }) as CSSProperties

const cardWidth = (w: number) => ({ '--w': `${w}px` }) as CSSProperties

function buildScene(
  root: HTMLElement,
  step: Exclude<MotionStep, { kind: 'banner' | 'field' }>,
  // `still` for reduced motion, `brief` when you are asked something, so nothing stops over it.
  { speed, still, brief }: { speed: number; still: boolean; brief: boolean },
  you: string | null,
  departed: Map<string, Place>,
  nextKey: () => string,
): { scene: Scene; skipped: Flight[] } {
  const skipped: Flight[] = []
  const sprites: Sprite[] = []
  const ends = (flight: Flight) => {
    const from =
      (flight.fromCard && departed.get(flight.fromCard)) || placeOf(root, flight.from, you)
    const to = placeOf(root, flight.to, you, flight.toCard)
    if (!from || !to) skipped.push(flight)
    return from && to ? { from, to } : null
  }
  if (step.kind === 'play') {
    const ends1 = ends(step.flight)
    const center = centerPlace(root)
    if (ends1 && center) {
      const total = LIFT_MS + SHOW_MS + LAND_MS
      sprites.push({
        key: nextKey(),
        card: step.flight.card,
        ...(step.flight.turn ? { flipAt: (LIFT_MS / total) * 0.5 } : {}),
        base: { w: center.w, h: center.h },
        frames: playFrames(ends1.from, center, ends1.to, center, [LIFT_MS, SHOW_MS, LAND_MS]),
        duration: total / speed,
        delay: 0,
        flight: step.flight,
        ...(cardLook(step.flight.card?.kind ?? '').rarity === 'legendary'
          ? { gleam: { at: (LIFT_MS - 40) / speed, speed } }
          : {}),
      })
    } else if (ends1) skipped.push(step.flight)
    if (step.with) {
      const ends2 = ends(step.with)
      if (ends2) sprites.unshift(moveSprite(nextKey(), step.with, ends2, speed, 1, 0.5))
    }
    return { scene: { sprites, bursts: [], burstMs: 0 }, skipped }
  }
  if (step.kind === 'deal') {
    const gap = Math.min(DEAL_GAP_MS, DEAL_MOST_MS / step.flights.length)
    step.flights.forEach((flight, i) => {
      const e = ends(flight)
      if (!e) return
      const sprite = moveSprite(nextKey(), flight, e, speed, i, 0.65)
      // It waits its turn out of sight: the deck still shows it.
      const [start, ...rest] = sprite.frames
      const frames = [{ ...start, opacity: 0 }, { ...start, offset: 0.01, opacity: 1 }, ...rest]
      sprites.push({ ...sprite, frames, duration: DEAL_MS / speed, delay: (i * gap) / speed })
    })
    return { scene: { sprites, bursts: [], burstMs: 0 }, skipped }
  }
  const lost = step.flights.filter((flight) => flight.lost)
  const center = lost.length > 0 ? centerPlace(root) : null
  const shown = center ? lostPlaces(center, lost.length) : []
  step.flights.forEach((flight, i) => {
    const e = ends(flight)
    const place = shown[lost.indexOf(flight)]
    if (!e) return
    if (place && !brief) {
      sprites.push(lostSprite(nextKey(), flight, e, place, lost.length, still))
    } else if (still) skipped.push(flight)
    else
      sprites.push(
        moveSprite(nextKey(), flight, e, speed, i, flight.to.at === 'discard' ? 0.4 : 0.65),
      )
  })
  const bursts = (step.bursts ?? []).flatMap((seat) => {
    const at = placeOf(root, { at: 'seat', seat }, you)
    return at ? [{ key: nextKey(), x: at.x, y: at.y }] : []
  })
  return { scene: { sprites, bursts, burstMs: BURST_MS / speed }, skipped }
}

// At its own pace however many steps wait, since it is there to be read.
function lostSprite(
  key: string,
  flight: Flight,
  { from, to }: { from: Place; to: Place },
  shown: Place,
  count: number,
  still: boolean,
): Sprite {
  const show = Math.min(LOST_MOST_MS, LOST_SHOW_MS + (count - 1) * LOST_MORE_MS)
  const base = { w: shown.w, h: shown.h }
  if (still) {
    return {
      key,
      card: flight.card,
      base,
      frames: fadeFrames(shown, base),
      duration: show,
      delay: 0,
      flight,
      leavesAt: show * 0.88,
    }
  }
  const leavesAt = LIFT_MS + show
  const duration = leavesAt + MOVE_MS
  return {
    key,
    card: flight.card,
    flipAt: (leavesAt + MOVE_MS * 0.4) / duration,
    faceDown: true,
    base,
    frames: lostFrames(from, shown, to, base, [LIFT_MS, show, MOVE_MS]),
    duration,
    delay: 0,
    flight,
    leavesAt,
  }
}

function moveSprite(
  key: string,
  flight: Flight,
  { from, to }: { from: Place; to: Place },
  speed: number,
  index: number,
  flipAt: number,
): Sprite {
  const base = from.w >= to.w ? { w: from.w, h: from.h } : { w: to.w, h: to.h }
  return {
    key,
    card: flight.card,
    ...(flight.turn || flight.lost ? { flipAt } : {}),
    ...(flight.lost ? { faceDown: true } : {}),
    base,
    frames: travelFrames(from, to, base),
    duration: MOVE_MS / speed,
    delay: (index * STAGGER_MS) / speed,
    flight,
  }
}
