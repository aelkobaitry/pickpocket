import type { Card, LogEntry, PlayerView } from '../game/index.js'
import type { PreviewGame } from './previewGame.ts'

// One beat of the motion preview: the view to show, and how long to leave it before the next.
export interface MotionBeat {
  game: PlayerView
  ms: number
}

const card = (id: string, kind: string): Card => ({ id, kind })

// A short game in views, as the server would send them: you draw and steal with Burgle, then
// Magpie's Corpse Explosion runs two rounds. It loops back to the start with no motion.
export function motionScript(
  { game: base, names }: PreviewGame,
  now: number,
): { beats: MotionBeat[]; names: Record<string, string> } {
  const [you, magpie, fox, raven] = base.seats.map((s) => s.id)
  let at = 100
  let game: PlayerView = {
    ...base,
    seats: base.seats.map((s) =>
      s.id === raven ? { ...s, cardCount: 1, shielded: false, inFront: [] } : s,
    ),
    turn: { seat: magpie, bonusPlays: 0 },
    phase: { kind: 'play', deadline: now + 30_000 },
  }
  const beats: MotionBeat[] = [{ game, ms: 1_200 }]
  const next = (change: (g: PlayerView) => PlayerView, entries: LogEntry[], ms: number) => {
    const stamped = entries.map((entry) => ({ ...entry, at: at++ }))
    game = { ...change(game), log: [...game.log, ...stamped] }
    beats.push({ game, ms })
  }
  const count = (g: PlayerView, seat: string, by: number) =>
    g.seats.map((s) => (s.id === seat ? { ...s, cardCount: s.cardCount + by } : s))
  const hand = (g: PlayerView) => g.hand ?? []

  const drawn = card('m1', 'looting-spree')
  next(
    (g) => ({
      ...g,
      hand: [...hand(g), drawn],
      seats: count(g, you, 1),
      drawCount: g.drawCount - 1,
      turn: { seat: you, bonusPlays: 0 },
      phase: { kind: 'play', deadline: now + 42_000 },
    }),
    [{ at: 0, type: 'turn', seat: you, drew: true }],
    1_600,
  )

  const burgle = hand(game).find((c) => c.kind === 'burgle')!
  next(
    (g) => ({
      ...g,
      hand: hand(g).filter((c) => c.id !== burgle.id),
      seats: count(g, you, -1),
      discard: [burgle, ...g.discard],
      phase: {
        kind: 'window',
        played: { seat: you, card: burgle, target: fox },
        alibis: [],
        deadline: now + 7_000,
      },
    }),
    [{ at: 0, type: 'play', seat: you, card: burgle, target: fox }],
    2_300,
  )

  const stolen = [card('m2', 'city-tax'), card('m3', 'burn')]
  next(
    (g) => ({
      ...g,
      hand: [...hand(g), ...stolen],
      seats: count({ ...g, seats: count(g, fox, -2) }, you, 2),
      turn: { seat: magpie, bonusPlays: 0 },
      phase: { kind: 'play', deadline: now + 60_000 },
    }),
    [
      { at: 0, type: 'took', seat: you, from: fox, count: 2, cards: stolen },
      { at: 0, type: 'turn', seat: magpie, drew: true },
    ],
    2_200,
  )
  game = { ...game, seats: count(game, magpie, 1), drawCount: game.drawCount - 1 }
  beats[beats.length - 1].game = game

  const boom = card('m4', 'corpse-explosion')
  next(
    (g) => ({
      ...g,
      seats: count(g, magpie, -1),
      discard: [boom, ...g.discard],
      phase: {
        kind: 'window',
        played: { seat: magpie, card: boom },
        alibis: [],
        deadline: now + 7_000,
      },
    }),
    [{ at: 0, type: 'play', seat: magpie, card: boom }],
    2_300,
  )

  // Round 1 takes Raven's last card, so a second round follows.
  const lost1 = hand(game)[0]
  const round1 = [card('m5', 'scavenge'), card('m6', 'purify')]
  next(
    (g) => ({
      ...g,
      hand: hand(g).slice(1),
      seats: count({ ...g, seats: count({ ...g, seats: count(g, you, -1) }, fox, -1) }, raven, -1),
      discard: [round1[1], round1[0], lost1, ...g.discard],
    }),
    [
      { at: 0, type: 'explosion', seat: magpie, card: boom, round: 1 },
      { at: 0, type: 'burned', seat: you, cards: [lost1] },
      { at: 0, type: 'burned', seat: fox, cards: [round1[0]] },
      { at: 0, type: 'burned', seat: raven, cards: [round1[1]] },
    ],
    2_400,
  )

  const lost2 = hand(game)[0]
  const round2 = card('m7', 'apprehend')
  next(
    (g) => ({
      ...g,
      hand: hand(g).slice(1),
      seats: count({ ...g, seats: count(g, you, -1) }, fox, -1),
      discard: [round2, lost2, ...g.discard],
    }),
    [
      { at: 0, type: 'explosion', seat: magpie, card: boom, round: 2 },
      { at: 0, type: 'burned', seat: you, cards: [lost2] },
      { at: 0, type: 'burned', seat: fox, cards: [round2] },
    ],
    3_200,
  )
  return { beats, names }
}

// Cards leave your hand for others': two of them to Magpie's Burgle, then one to Fox's City Tax, then
// all that is left to Raven's Switcheroo.
export function stolenScript(
  { game: base, names }: PreviewGame,
  now: number,
): { beats: MotionBeat[]; names: Record<string, string> } {
  const [you, magpie, fox, raven] = base.seats.map((s) => s.id)
  let at = 100
  let game: PlayerView = {
    ...base,
    seats: base.seats.map((s) => ({ ...s, shielded: false, inFront: [] })),
    turn: { seat: magpie, bonusPlays: 0 },
    phase: { kind: 'play', deadline: now + 30_000 },
  }
  const beats: MotionBeat[] = [{ game, ms: 800 }]
  const take = (seat: string, lost: Card[], got: Card[], ms: number) => {
    const ids = new Set(lost.map((c) => c.id))
    const by = lost.length - got.length
    const entries: LogEntry[] = [{ at: at++, type: 'took', seat, from: you, count: lost.length }]
    if (got.length > 0) {
      entries.push({ at: at++, type: 'took', seat: you, from: seat, count: got.length, cards: got })
    }
    game = {
      ...game,
      hand: [...game.hand!.filter((c) => !ids.has(c.id)), ...got],
      seats: game.seats.map((s) => {
        if (s.id === you) return { ...s, cardCount: s.cardCount - by }
        return s.id === seat ? { ...s, cardCount: s.cardCount + by } : s
      }),
      turn: { seat, bonusPlays: 0 },
      log: [...game.log, ...entries],
    }
    beats.push({ game, ms })
  }
  take(magpie, game.hand!.slice(0, 2), [], 3_400)
  take(fox, [game.hand![1]], [], 3_000)
  take(raven, game.hand!, [card('w1', 'city-tax'), card('w2', 'burn')], 4_800)
  return { beats, names }
}

// Magpie puts up a Giant Shield, then you do. Each waits on the pile while its window is open, then
// goes up over its player.
export function forceFieldScript(
  { game: base, names }: PreviewGame,
  now: number,
): { beats: MotionBeat[]; names: Record<string, string> } {
  const [you, magpie] = base.seats.map((s) => s.id)
  let at = 100
  let game: PlayerView = {
    ...base,
    seats: base.seats.map((s) => ({ ...s, shielded: false, inFront: [] })),
    turn: { seat: magpie, bonusPlays: 0 },
    phase: { kind: 'play', deadline: now + 30_000 },
  }
  const beats: MotionBeat[] = [{ game, ms: 900 }]
  const beat = (change: Partial<PlayerView>, entries: LogEntry[], ms: number) => {
    const stamped = entries.map((entry) => ({ ...entry, at: at++ }))
    game = { ...game, ...change, log: [...game.log, ...stamped] }
    beats.push({ game, ms })
  }
  const yours = base.hand!.find((c) => c.kind === 'giant-shield')!
  for (const [seat, shield] of [
    [magpie, card('f1', yours.kind)],
    [you, yours],
  ] as const) {
    if (seat === you) {
      beat(
        { turn: { seat, bonusPlays: 0 }, phase: { kind: 'play', deadline: now + 42_000 } },
        [{ at: 0, type: 'turn', seat, drew: false }],
        1_000,
      )
    }
    const under = game.discard
    beat(
      {
        hand: game.hand!.filter((c) => c.id !== shield.id),
        seats: game.seats.map((s) => (s.id === seat ? { ...s, cardCount: s.cardCount - 1 } : s)),
        discard: [shield, ...under],
        phase: {
          kind: 'window',
          played: { seat, card: shield },
          alibis: [],
          deadline: now + 7_000,
        },
      },
      [{ at: 0, type: 'play', seat, card: shield }],
      2_200,
    )
    beat(
      {
        seats: game.seats.map((s) =>
          s.id === seat ? { ...s, shielded: true, inFront: [shield] } : s,
        ),
        discard: under,
        phase: { kind: 'play', deadline: now + 30_000 },
      },
      [],
      2_600,
    )
  }
  return { beats, names }
}

// Every player still in has a Giant Shield on the pile, and all of them go up at once.
export function forceFieldsScript(
  { game: base, names }: PreviewGame,
  now: number,
): { beats: MotionBeat[]; names: Record<string, string> } {
  const kept = base.hand!.find((c) => c.kind === 'giant-shield')!
  const shields = base.seats
    .filter((s) => !s.out)
    .map((s, i) => ({ seat: s.id, card: i === 0 ? kept : card(`f${i}`, kept.kind) }))
  const last = shields[shields.length - 1]
  const waiting: PlayerView = {
    ...base,
    hand: base.hand!.filter((c) => c.id !== kept.id),
    seats: base.seats.map((s, i) => ({
      ...s,
      cardCount: s.cardCount - (i === 0 ? 1 : 0),
      shielded: false,
      inFront: [],
    })),
    discard: [...shields.map((s) => s.card).reverse(), ...base.discard],
    turn: { seat: last.seat, bonusPlays: 0 },
    phase: { kind: 'window', played: last, alibis: [], deadline: now + 7_000 },
    log: [
      ...base.log,
      ...shields.map((s, i): LogEntry => ({
        at: 100 + i,
        type: 'play',
        seat: s.seat,
        card: s.card,
      })),
    ],
  }
  const up: PlayerView = {
    ...waiting,
    seats: waiting.seats.map((s) => {
      const shield = shields.find((one) => one.seat === s.id)
      return shield ? { ...s, shielded: true, inFront: [shield.card] } : s
    }),
    discard: base.discard,
    phase: { kind: 'play', deadline: now + 30_000 },
  }
  return {
    beats: [
      { game: waiting, ms: 800 },
      { game: up, ms: 3_000 },
    ],
    names,
  }
}

// A game that has just started: the first hands, dealt from the deck, then Magpie's own draw.
export function dealScript(
  { game: base, names }: PreviewGame,
  now: number,
): { beats: MotionBeat[]; names: Record<string, string> } {
  const first = base.seats[1].id
  const hand = (base.hand ?? []).slice(0, 7)
  const game: PlayerView = {
    ...base,
    hand,
    seats: base.seats.map((s) => ({
      ...s,
      cardCount: s.id === first ? 8 : 7,
      out: false,
      shielded: false,
      inFront: [],
      away: false,
    })),
    discard: [],
    drawCount: 40,
    turn: { seat: first, bonusPlays: 0 },
    finishOrder: [],
    phase: { kind: 'play', deadline: now + 120_000 },
    log: [{ at: 1, type: 'turn', seat: first, drew: true }],
    logStart: 0,
  }
  return { beats: [{ game, ms: 3_600 }], names }
}
