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
