import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { ChatFeed } from '../chat/ChatFeed.tsx'
import type { Card as CardData, LogEntry, PlayerView } from '../game/index.js'
import type { LiveChat } from '../live/index.js'
import { flipFrames, travelFrames } from '../motion/frames.ts'
import { placeOf } from '../motion/places.ts'
import { describeLobby } from '../lobby/lobbyText.ts'
import { GameOverPanel } from '../play/GameOverPanel.tsx'
import { PlayStatus } from '../play/PlayStatus.tsx'
import { logLines } from '../play/playText.ts'
import { PREVIEW_NOW, PREVIEW_ROOM, previewGame, previewOver } from '../preview/previewGame.ts'
import { Card, Table, seatingFor, turnText } from '../table/index.ts'
import { quietChat } from './chat.ts'
import { $, $$, EASE, PRE, at, isNew, make, tap } from './tools.ts'

const LIFT = 520
export const card = (id: string, kind: string): CardData => ({ id, kind })
const began = Date.now()
// The countdown runs, from the preview's own clock.
const now = () => PREVIEW_NOW + (Date.now() - began - PRE)

const YOU = 'p0'
const MAGPIE = 'p1'
const RAVEN = 'p3'

// Four players, nobody shielded, and no card in your hand that could answer.
function start(change: (g: PlayerView) => PlayerView = (g) => g) {
  const { game, names } = previewGame(4)
  const plain: PlayerView = {
    ...game,
    hand: game.hand!.map((c) => (c.kind === 'decoy-trap' ? card(c.id, 'scavenge') : c)),
    seats: game.seats.map((s) => ({
      ...s,
      cardCount: s.id === RAVEN ? 6 : s.cardCount,
      shielded: false,
      inFront: [],
      away: false,
    })),
    phase: { kind: 'play', deadline: PREVIEW_NOW + 48_000 },
  }
  return { game: change(plain), names }
}

let stamp = 100
function after(g: PlayerView, entries: LogEntry[], change: Partial<PlayerView>): PlayerView {
  return { ...g, ...change, log: [...g.log, ...entries.map((e) => ({ ...e, at: stamp++ }))] }
}
const counted = (g: PlayerView, by: Record<string, number>) =>
  g.seats.map((s) => ({ ...s, cardCount: s.cardCount + (by[s.id] ?? 0) }))

const window7 = (
  g: PlayerView,
  seat: string,
  played: CardData,
  target: string | undefined,
  from: number,
  extra: Partial<PlayerView> = {},
) =>
  after(g, [{ at: 0, type: 'play', seat, card: played, ...(target ? { target } : {}) }], {
    seats: counted(g, { [seat]: -1 }),
    discard: [played, ...g.discard],
    phase: {
      kind: 'window',
      played: { seat, card: played, ...(target ? { target } : {}) },
      alibis: [],
      deadline: PREVIEW_NOW + from + 7_000,
    },
    ...extra,
  })

interface ShowProps {
  game: PlayerView
  names: Record<string, string>
  sending?: boolean
  onPlay?: (id: string) => void
  over?: ReactNode
  status?: ReactNode
  chat?: LiveChat
  // The log to show in the chat, where the table runs ahead of the server.
  logged?: PlayerView
}

export function Show({ game, names, sending = false, onPlay, over, status, chat, logged }: ShowProps) {
  const seating = seatingFor(game, { names })
  const [quiet] = useState(() => chat ?? quietChat())
  return (
    <Table
      game={game}
      seating={seating}
      onPlay={onPlay}
      onArrange={() => {}}
      header={
        <>
          <div className="table-title">
            <p className="table-turn">
              <span className="table-game">Game 3</span>{' '}
              {game.phase.kind === 'play' ? null : turnText(game, seating)}
            </p>
          </div>
          <div className="table-leave">
            <button type="button" className="button button-small">
              Leave
            </button>
          </div>
        </>
      }
      status={
        status ?? (
          <PlayStatus
            game={game}
            names={names}
            play={{ prompt: null, sending, error: null, target() {}, cancel() {} }}
            over={over}
            now={now}
            title={turnText(game, seating)}
          />
        )
      }
      chat={<ChatFeed newest={logLines(logged ?? game, names)} chat={quiet} game={1} you={YOU} />}
    />
  )
}

// 1. The card you play goes up at once, and the server's answer arrives while it is in the air.
export function PlayDemo() {
  const [first] = useState(() =>
    start((g) => ({ ...g, turn: { seat: YOU, bonusPlays: 0 } })),
  )
  const [game, setGame] = useState(first.game)
  const [truth, setTruth] = useState(first.game)
  const [sending, setSending] = useState(false)
  useEffect(() => {
    const it = () => $('.player-hand [data-kind="city-tax"]')
    tap(500, it)
    tap(1300, it)
  }, [])
  function play(id: string) {
    const played = game.hand!.find((c) => c.id === id)!
    const gone = { hand: game.hand!.filter((c) => c.id !== id) }
    const done = window7(game, YOU, played, undefined, 1900, gone)
    setSending(true)
    if (isNew) setGame({ ...done, phase: game.phase })
    setTimeout(() => {
      setSending(false)
      setGame(done)
      setTruth(done)
    }, 600)
  }
  return <Show {...first} game={game} logged={truth} sending={sending} onPlay={play} />
}

function light(where: Element | null, className: string, forMs: number) {
  if (!where) return
  const el = make(className, where)
  const total = 260 + forMs + 380
  el.animate(
    [
      { offset: 0, opacity: 0 },
      { offset: 160 / total, opacity: 1 },
      { offset: 620 / total, opacity: 0.72 },
      { offset: (260 + forMs) / total, opacity: 0.72 },
      { offset: 1, opacity: 0 },
    ],
    { duration: total, fill: 'both' },
  )
}

// The hand jumps back from the card in the middle, once, and settles.
function flinch(el: Element | null, by: number) {
  el?.animate(
    [
      { offset: 0, transform: 'none', easing: 'ease-out' },
      { offset: 0.2, transform: `translateY(${by}px) rotate(-1.6deg)`, easing: 'ease-in-out' },
      { offset: 0.45, transform: `translateY(${-by * 0.35}px) rotate(1.1deg)`, easing: 'ease-in-out' },
      { offset: 0.7, transform: `translateY(${by * 0.15}px) rotate(-0.5deg)`, easing: 'ease-in-out' },
      { offset: 1, transform: 'none' },
    ],
    { duration: 460 },
  )
}

// 2. Whoever a card is aimed at.
export function AimDemo() {
  const [first] = useState(() => start())
  const [game, setGame] = useState(first.game)
  useEffect(() => {
    let g = first.game
    const next = (ms: number, change: (g: PlayerView) => PlayerView) =>
      at(ms, () => {
        g = change(g)
        setGame(g)
      })
    next(400, (g) => window7(g, MAGPIE, card('b1', 'burgle'), RAVEN, 400))
    next(3000, (g) =>
      after(
        g,
        [
          { at: 0, type: 'took', seat: MAGPIE, from: RAVEN, count: 2 },
          { at: 0, type: 'turn', seat: 'p2', drew: false },
        ],
        {
          seats: counted(g, { [MAGPIE]: 2, [RAVEN]: -2 }),
          turn: { seat: 'p2', bonusPlays: 0 },
          phase: { kind: 'play', deadline: PREVIEW_NOW + 63_000 },
        },
      ),
    )
    next(4200, (g) => window7(g, 'p2', card('b2', 'burn'), YOU, 4200))
    if (!isNew) return
    at(400 + LIFT - 60, () => {
      const seat = $(`.seat[data-seat-id="${RAVEN}"]`)
      light(seat, 'idea-hit', 1950)
      flinch($('.fan-cards', seat!), 9)
    })
    at(4200 + LIFT - 60, () => {
      light($('.table-surface'), 'idea-hit-you', 4000)
      flinch($('.player-hand .hand'), 13)
    })
  }, [first])
  return <Show {...first} game={game} />
}

interface Dealt {
  k: number
  seat: string
  card?: CardData
}

// One card on its way from the deck, moving as today's draws do.
function Flyer({ dealt, onLand }: { dealt: Dealt; onLand: () => void }) {
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 62, h: 86.8 })
  useLayoutEffect(() => {
    const el = root.current!
    const from = placeOf(document, { at: 'deck' }, YOU)!
    const to = placeOf(document, { at: 'seat', seat: dealt.seat }, YOU, dealt.card?.id)!
    const base = from.w >= to.w ? from : to
    setSize(base)
    const timing = { duration: 440, fill: 'both' as const }
    const flight = el.animate(travelFrames(from, to, base), timing)
    if (dealt.card) {
      const flip = flipFrames(0.65)
      $('.motion-flip', el)!.animate(flip.turn, timing)
      $('.motion-back', el)!.animate(flip.back, timing)
      $('.motion-face', el)!.animate(flip.face, timing)
    }
    flight.onfinish = onLand
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const style = { '--w': `${size.w}px` } as CSSProperties
  return (
    <div ref={root} className="motion-card" style={{ width: size.w, height: size.h }}>
      <div className="motion-flip">
        <Card className="motion-back" style={style} />
        {dealt.card && <Card kind={dealt.card.kind} className="motion-face" style={style} />}
      </div>
    </div>
  )
}

// 3. The table just after the host pressed start.
export function DealtTable() {
  const [{ game: whole, names }] = useState(() =>
    start((g) => ({
      ...g,
      log: [],
      discard: [],
      drawCount: 24,
      seats: g.seats.map((s) => ({ ...s, cardCount: 7 })),
      phase: { kind: 'play', deadline: PREVIEW_NOW + 61_000 },
    })),
  )
  const [plan] = useState(() => {
    const order = [MAGPIE, 'p2', RAVEN, YOU]
    const cards = Array.from(
      { length: 28 },
      (_, k): Dealt => ({
        k,
        seat: order[k % 4],
        ...(order[k % 4] === YOU ? { card: whole.hand![Math.floor(k / 4)] } : {}),
      }),
    )
    return cards
  })
  const [out, setOut] = useState(isNew ? 0 : plan.length)
  const [landed, setLanded] = useState<number[]>(() => (isNew ? [] : plan.map((d) => d.k)))
  useEffect(() => {
    if (!isNew) return
    for (const { k } of plan) setTimeout(() => setOut(k + 1), 160 + k * 48)
  }, [plan])
  const down = plan.filter((d) => landed.includes(d.k))
  const shown: PlayerView = {
    ...whole,
    drawCount: whole.drawCount + plan.length - out,
    seats: whole.seats.map((s) => ({
      ...s,
      cardCount: s.id === YOU ? 7 : down.filter((d) => d.seat === s.id).length,
    })),
  }
  const missing = plan.filter((d) => d.card && !landed.includes(d.k)).map((d) => d.card!.id)
  return (
    <>
      {missing.length > 0 && (
        <style>{missing.map((id) => `[data-card-id="${id}"]{opacity:0}`).join('')}</style>
      )}
      {down.length < plan.length && <style>{'.seat .card-empty{opacity:0}'}</style>}
      <Show game={shown} names={names} />
      <div className="motion-layer" aria-hidden="true">
        {plan
          .filter((d) => d.k < out && !landed.includes(d.k))
          .map((d) => (
            <Flyer key={d.k} dealt={d} onLand={() => setLanded((was) => [...was, d.k])} />
          ))}
      </div>
    </>
  )
}

const STAR = 'M10 3.8 11.6 8.2 16.3 8.4 12.6 11.2 13.9 15.7 10 13.2 6.1 15.7 7.4 11.2 3.7 8.4 8.4 8.2Z'

// Coins thrown up from the winner's hand, each on its own arc, the same in every run.
function spill() {
  const hand = $('.your-place')!.getBoundingClientRect()
  const x0 = hand.left + hand.width / 2
  const y0 = hand.top + 26
  for (let i = 0; i < 18; i++) {
    const side = ((i * 7) % 18) / 17 - 0.5
    const size = 15 + ((i * 5) % 11)
    const up = 250 + ((i * 83) % 190)
    const out = side * 400
    const ms = 1350 + ((i * 61) % 420)
    const coin = make('idea-coin', document.body)
    coin.style.cssText = `left:${x0 - size / 2}px;top:${y0 - size / 2}px;width:${size}px;height:${size}px`
    coin.innerHTML = `<svg viewBox="0 0 20 20"><path d="${STAR}"/></svg>`
    const frames: Keyframe[] = []
    for (let s = 0; s <= 30; s++) {
      const t = s / 30
      // Up fast and down with its own weight, past where it started.
      const y = -up * 4 * t * (1 - t) * 1.05 + 190 * t * t
      const spin = Math.cos(t * Math.PI * (4 + (i % 3)) + i)
      frames.push({
        offset: t,
        opacity: t > 0.86 ? (1 - t) / 0.14 : 1,
        transform: `translate(${out * t}px, ${y}px) rotate(${side * 260 * t}deg) scaleX(${spin})`,
      })
    }
    coin.animate(frames, { duration: ms, delay: (i % 6) * 34, fill: 'both' })
  }
}

// 4. You win.
export function WinDemo() {
  const [end] = useState(() => previewOver('host'))
  const [boom] = useState(() => card('x1', 'corpse-explosion'))
  const [before] = useState((): PlayerView => {
    const g = end.game
    return {
      ...g,
      seats: g.seats.map((s) => ({
        ...s,
        cardCount: s.id === YOU ? 2 : s.id === 'p2' ? 0 : 1,
        out: s.id === 'p2',
      })),
      discard: [boom, ...g.discard],
      finishOrder: [['p2']],
      log: [
        { at: 20, type: 'out', seats: ['p2'] },
        { at: 21, type: 'play', seat: YOU, card: boom },
      ],
      phase: {
        kind: 'window',
        played: { seat: YOU, card: boom },
        alibis: [],
        deadline: PREVIEW_NOW + 500,
      },
    }
  })
  const [lost] = useState(() => [card('x2', 'purify'), card('x3', 'scavenge')])
  const [won] = useState((): PlayerView => ({
    ...before,
    seats: end.game.seats,
    finishOrder: end.game.finishOrder,
    discard: [lost[1], lost[0], ...before.discard],
    phase: end.game.phase,
    log: [
      ...before.log,
      { at: 22, type: 'explosion', seat: YOU, card: boom, round: 1 },
      { at: 23, type: 'burned', seat: MAGPIE, cards: [lost[0]] },
      { at: 23, type: 'burned', seat: RAVEN, cards: [lost[1]] },
      { at: 24, type: 'out', seats: [MAGPIE, RAVEN] },
      { at: 25, type: 'over', winners: [YOU], tie: false },
    ],
  }))
  const [game, setGame] = useState(before)
  const [told, setTold] = useState(!isNew)
  useEffect(() => {
    at(500, () => setGame(won))
    if (isNew) at(1900, () => setTold(true))
  }, [won])
  const over = game.phase.kind === 'over'
  useLayoutEffect(() => {
    if (!isNew || !over || !told) return
    const heading = $('.over-heading')!
    heading.animate(
      [
        { clipPath: 'inset(-10% 50% -10% 50%)', transform: 'scale(0.94)' },
        { clipPath: 'inset(-10% -2% -10% -2%)', transform: 'none' },
      ],
      { duration: 520, easing: EASE, fill: 'both' },
    )
    $$('.over-order > li, .over-next').forEach((el, i) =>
      el.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 380, delay: 320 + i * 90, easing: EASE, fill: 'both' },
      ),
    )
    const gold = make('idea-gold', $('.table-surface')!)
    gold.animate(
      [
        { offset: 0, opacity: 0 },
        { offset: 0.12, opacity: 1 },
        { offset: 0.5, opacity: 0.8 },
        { offset: 1, opacity: 0.5 },
      ],
      { duration: 2600, fill: 'both' },
    )
    spill()
  }, [over, told])
  const people = end.people.map((p) => ({ ...p, isHost: p.id === end.hostId, away: false }))
  const view = {
    version: 1,
    serverNow: PREVIEW_NOW,
    room: { ...PREVIEW_ROOM, people, hostId: end.hostId, gameNumber: 3, seatNames: end.names },
    you: end.you,
    game,
  }
  const panel = (
    <div className={isNew ? 'idea-won' : undefined} style={{ display: 'contents' }}>
      <GameOverPanel
        game={game}
        names={end.names}
        kitties={[]}
        lobby={describeLobby(view, end.you)}
        you={end.you}
        back={{ pending: false, error: null, press: async () => {}, clearError() {} }}
      />
    </div>
  )
  const waiting = over && !told
  return (
    <Show
      game={game}
      names={end.names}
      over={panel}
      status={waiting ? <div className="play-status" /> : undefined}
    />
  )
}

// 5. A Decoy Trap cancels a card.
export function CancelDemo() {
  const [first] = useState(() =>
    start((g) => {
      const open = window7(g, MAGPIE, card('b1', 'burgle'), 'p2', -2000)
      return open
    }),
  )
  const [game, setGame] = useState(first.game)
  useEffect(() => {
    at(500, () => {
      const trap = card('d1', 'decoy-trap')
      const g = first.game
      if (g.phase.kind !== 'window') return
      setGame(
        after(g, [{ at: 0, type: 'alibi', seat: 'p2', card: trap }], {
          seats: counted(g, { p2: -1 }),
          discard: [trap, ...g.discard],
          phase: {
            ...g.phase,
            alibis: [{ seat: 'p2', card: trap }],
            deadline: PREVIEW_NOW + 7_500,
          },
        }),
      )
      if (!isNew) return
      requestAnimationFrame(() => {
        const badge = $('.window-badge')!
        badge.animate(
          [
            { offset: 0, opacity: 0, transform: 'scale(2.1) rotate(-9deg)', easing: 'ease-in' },
            { offset: 0.42, opacity: 1, transform: 'scale(0.93) rotate(-4deg)', easing: 'ease-out' },
            { offset: 0.7, opacity: 1, transform: 'scale(1.06) rotate(-4deg)' },
            { offset: 1, opacity: 1, transform: 'scale(1) rotate(-3deg)' },
          ],
          { duration: 340, delay: LIFT + 40, fill: 'both' },
        )
        const line = make('idea-strike', $('.window-played')!, 'span')
        line.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], {
          duration: 260,
          delay: LIFT + 180,
          easing: EASE,
          fill: 'both',
        })
      })
    })
  }, [first])
  return <Show {...first} game={game} />
}

// 6. A legendary card shows in the middle.
export function LegendDemo() {
  const [first] = useState(() => start())
  const [game, setGame] = useState(first.game)
  useEffect(() => {
    at(400, () =>
      setGame((g) => window7(g, MAGPIE, card('r1', 'raise-dead'), undefined, 400)),
    )
    if (!isNew) return
    at(400 + LIFT - 40, () => {
      const face = $('.motion-layer .motion-face')
      const flip = $('.motion-layer .motion-flip')
      if (!face || !flip) return
      const halo = document.createElement('div')
      halo.className = 'idea-halo'
      flip.prepend(halo)
      halo.animate([{ opacity: 0 }, { offset: 0.35, opacity: 1 }, { opacity: 0 }], {
        duration: 900,
        fill: 'both',
      })
      const gleam = make('idea-gleam', face)
      const ray = make('', gleam, 'i')
      ray.animate([{ transform: 'translateX(-75%)' }, { transform: 'translateX(75%)' }], {
        duration: 620,
        delay: 90,
        easing: 'cubic-bezier(0.45, 0.05, 0.35, 1)',
        fill: 'both',
      })
    })
  }, [first])
  return <Show {...first} game={game} />
}
