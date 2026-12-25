import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, RefObject } from 'react'
import type { Card as CardData, PlayerView } from '../game/index.js'
import { Card } from '../table/Card.tsx'
import { MotionQueue } from './queue.ts'
import { ForceField } from './ForceField.tsx'
import { fieldOver } from './field.ts'
import type { Field } from './field.ts'
import { centerPlace, handPlaces, placeOf } from './places.ts'
import type { Place } from './places.ts'
import {
  NOTHING_HELD,
  addHeld,
  continues,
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
  FIELD_LEAD_MS,
  FIELD_MS,
  LAND_MS,
  LIFT_MS,
  MOVE_MS,
  SHOW_MS,
  STAGGER_MS,
} from './tokens.ts'
import { flipFrames, playFrames, travelFrames } from './frames.ts'

interface MotionLayerProps {
  game: PlayerView
  // Holds the table the cards fly over.
  scope: RefObject<HTMLElement | null>
  // What the table should hold back until the cards on their way land.
  onHeld: (held: Held) => void
}

interface Sprite {
  key: string
  card: CardData | null
  // Starts as a back and turns face up this far through.
  flipAt?: number
  base: { w: number; h: number }
  frames: Keyframe[]
  duration: number
  delay: number
  flight: Flight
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
export function MotionLayer({ game, scope, onHeld }: MotionLayerProps) {
  const [scene, setScene] = useState<Scene | null>(null)
  const [banner, setBanner] = useState<Banner | null>(null)
  const [fields, setFields] = useState<Shown[]>([])
  const nodes = useRef(new Map<string, HTMLElement>())
  const shown = useRef<(() => void) | null>(null)
  const running = useRef(new Set<Animation>())
  const held = useRef<Held>(NOTHING_HELD)
  const last = useRef<PlayerView | null>(null)
  // Where your cards sat in your hand, so one you play or give lifts from its place.
  const seen = useRef(new Map<string, Place>())
  const departed = useRef(new Map<string, Place>())
  const report = useRef(onHeld)
  const youRef = useRef(game.you)
  useLayoutEffect(() => {
    report.current = onHeld
    youRef.current = game.you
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
        const flip = flipFrames(sprite.flipAt)
        const turner = el.querySelector('.motion-flip')
        const back = el.querySelector('.motion-back')
        const face = el.querySelector('.motion-face')
        if (turner) animations.push(turner.animate(flip.turn, timing))
        if (back) animations.push(back.animate(flip.back, timing))
        if (face) animations.push(face.animate(flip.face, timing))
      }
      for (const animation of animations) running.current.add(animation)
      return animations[0].finished.then(
        () => {
          for (const animation of animations) running.current.delete(animation)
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
        const flights = flightsOf(step)
        if (!root || !canAnimate() || prefersReducedMotion() || document.hidden) {
          flights.forEach(land)
          return
        }
        const built = buildScene(root, step, speed, youRef.current, departed.current, () =>
          String(++counter),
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
      },
      idle() {
        departed.current.clear()
        setHeld(NOTHING_HELD)
      },
    })
    queue.current = made
    return () => {
      made.flush()
      queue.current = null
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
    else if (prev && prev !== game) {
      const steps = motionSteps(prev, game)
      const playable = prefersReducedMotion()
        ? steps.filter((step) => step.kind === 'banner' || step.kind === 'field')
        : steps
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
        }
        for (const [seat, n] of Object.entries(adding.seats)) {
          merged.seats[seat] = (merged.seats[seat] ?? 0) + n
        }
        held.current = merged
        report.current(merged)
        queue.current?.push(playable)
      }
    }
    if (root) seen.current = handPlaces(root)
  }, [game, scope])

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
          className="motion-card"
          style={{
            width: sprite.base.w,
            height: sprite.base.h,
            transform: sprite.frames[0].transform as string,
          }}
        >
          <div className="motion-flip">
            {sprite.card === null || sprite.flipAt !== undefined ? (
              <Card size="large" className="motion-back" style={cardWidth(sprite.base.w)} />
            ) : null}
            {/* Set in the type of a card at rest, so nothing on it changes as it leaves or lands. */}
            {sprite.card && (
              <Card
                kind={sprite.card.kind}
                art={sprite.card.art}
                className="motion-face"
                style={cardWidth(sprite.base.w)}
              />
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

const cardWidth = (w: number) => ({ '--w': `${w}px` }) as CSSProperties

function buildScene(
  root: HTMLElement,
  step: Exclude<MotionStep, { kind: 'banner' | 'field' }>,
  speed: number,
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
      })
    } else if (ends1) skipped.push(step.flight)
    if (step.with) {
      const ends2 = ends(step.with)
      if (ends2) sprites.unshift(moveSprite(nextKey(), step.with, ends2, speed, 1, 0.5))
    }
    return { scene: { sprites, bursts: [], burstMs: 0 }, skipped }
  }
  step.flights.forEach((flight, i) => {
    const e = ends(flight)
    if (e)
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
    ...(flight.turn ? { flipAt } : {}),
    base,
    frames: travelFrames(from, to, base),
    duration: MOVE_MS / speed,
    delay: (index * STAGGER_MS) / speed,
    flight,
  }
}
