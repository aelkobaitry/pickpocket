import deckFile from '../../config/deck.json' with { type: 'json' }
import { CARD_DEFS, RARITIES } from '../game/index.js'
import type { Card, LogEntry, PlayedView, PlayerView } from '../game/index.js'
import type { ChatMessage, RoomSummary, RoomsReply } from '../live/protocol.js'
import {
  dealScript,
  forceFieldScript,
  forceFieldsScript,
  motionScript,
  stolenScript,
} from './motionScript.ts'

export const PREVIEW_NAMES = ['Wren', 'Magpie', 'Fox', 'Raven', 'Otter', 'Badger', 'Heron', 'Lynx']
// Magpie's seat, whose turn it is, gets one of the longest names, with the turn coin after it.
const PREVIEW_KITTIES = ['Patchie', 'Tumble', 'Skye', 'Yoda', 'Cleo']
const COUNTS = [7, 5, 8, 3, 0]
// The starting pool's cards, so a switched-off card never shows in a table preview's hands.
const POOL: Readonly<Record<string, number>> = deckFile.cards
const KINDS = CARD_DEFS.map((def) => def.kind).filter((kind) => (POOL[kind] ?? 0) > 0)
// One of each rarity and the cancel card, so a 7-card hand shows them all.
const HAND = [
  'pickpocket',
  'burgle',
  'city-tax',
  'decoy-trap',
  'giant-shield',
  'looting-spree',
  'raise-dead',
]
const kindAt = (i: number) => (i < HAND.length ? HAND[i] : KINDS[i % KINDS.length])
// So the tables show a full-art copy among the others.
const FULL_ART_AT = HAND.indexOf('giant-shield')

export interface PreviewGame {
  game: PlayerView
  names: Record<string, string>
  // The seats bots play, by id.
  kitties?: string[]
}

export type PreviewChoice =
  | 'pickpocket'
  | 'give'
  | 'rarity'
  | 'wait'
  | 'discard'
  | 'blind'
  | 'explosion'
  | 'loot-again'
  | 'blind-wait'

export interface PreviewOptions {
  handSize?: number
  watching?: boolean
  window?: boolean
  // A window where Fox's card hits you and you hold a Counterattack and a Decoy Trap.
  counter?: boolean
  // Skips, extra turns and No Retreat on the seats, with their log lines.
  marks?: boolean
  // A long log, for the chat to mix with what people say (previewSaid).
  chat?: boolean
  // The Dual Wield prompt, picking the card to play with it.
  pair?: boolean
  // The prompt for a card's second player, the first already picked.
  combo?: boolean
  // The question a card asks before it hits someone.
  target?: boolean
  // Your optional play after an Adrenaline Rush, with End turn.
  more?: boolean
  // Your optional second play of a No Retreat turn, with End turn.
  retreat?: boolean
  // A Giant Shield lies in front of every seat still in, and two in front of you and Magpie.
  shield?: boolean
  choice?: PreviewChoice
  // Cards held by the player after you, to show how a big hand fans out.
  nextCount?: number
  // The discard pile's cards on show, with this many in the pile.
  discardShown?: number
  // Your turn has just started: you drew and have a card to play.
  yours?: boolean
  // Everyone but you is a kitty.
  kitties?: boolean
}

export function previewGame(
  players: number,
  {
    handSize = HAND.length,
    watching = false,
    window = false,
    counter = false,
    marks = false,
    chat = false,
    pair = false,
    combo = false,
    target = false,
    more = false,
    retreat = false,
    shield = false,
    choice,
    nextCount,
    discardShown,
    yours = false,
    kitties = false,
  }: PreviewOptions = {},
) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`)
  const hand: Card[] = Array.from({ length: handSize }, (_, i) =>
    i === FULL_ART_AT
      ? { ...card(`c${i + 1}`, kindAt(i)), art: 'full' }
      : card(`c${i + 1}`, kindAt(i)),
  )
  if (counter) hand.splice(0, 1, card('c1', COUNTER_KIND))
  if (pair) hand.splice(0, 1, card('c1', DOUBLE_KIND))
  if (combo) hand.splice(0, 1, card('c1', COMBO_KIND))
  if (target) hand.splice(0, 1, card('c1', 'burgle'))
  const game: PlayerView = {
    you: watching ? null : 'p0',
    hand: watching ? null : hand,
    seats: ids.map((id, i) => {
      const shielded = shield ? i !== 5 : i === 3
      return {
        id,
        cardCount:
          i === 0 ? hand.length : i === 1 && nextCount !== undefined ? nextCount : COUNTS[i - 1],
        out: i === 5,
        shielded,
        inFront: shielded ? shieldsAt(i, shield) : [],
        away: i === 4,
        ...NO_MARKS,
        ...(marks ? PREVIEW_MARKS[i] : {}),
        ...(retreat && i === 0 ? { noDraw: true, turnPlays: 2 } : {}),
      }
    }),
    discard: pileUnder(
      window
        ? card('c94', CANCEL_KIND)
        : choice
          ? CHOICE_PLAYS[choice](ids).card
          : more
            ? rush()
            : retreat
              ? card('c62', 'burgle')
              : card('c91', 'burgle'),
      discardShown ?? 3 + (window ? 2 : 0) + (choice || more ? 1 : 0) + (retreat ? 4 : 0),
    ),
    drawCount: 9,
    turn: {
      seat:
        (choice && YOUR_PLAYS.includes(choice)) || more || pair || combo || target || retreat
          ? 'p0'
          : 'p1',
      bonusPlays: 0,
    },
    finishOrder: [],
    phase: { kind: 'play', deadline: 0 },
    log: players < 3 ? twoPlayerLog(ids) : previewLog(ids, window),
    config: PREVIEW_CONFIG,
  }
  if (window) game.phase = previewWindow(ids)
  if (counter) {
    game.phase = previewCounter(ids)
    game.discard[0] = game.phase.played.card
    game.log.push({ at: 9, type: 'play', ...game.phase.played })
  }
  if (marks) game.log.push(...marksLog(ids))
  if (chat) game.log = chatLog(ids)
  if (yours) {
    game.turn = { seat: ids[0], bonusPlays: 0 }
    game.phase = { kind: 'play', deadline: PREVIEW_NOW + 42_000 }
    game.log.push({ at: 9, type: 'turn', seat: ids[0], drew: true })
  }
  if (pair || combo || target) game.phase = { kind: 'play', deadline: PREVIEW_NOW + 38_000 }
  if (retreat) {
    game.phase = { kind: 'play', deadline: PREVIEW_NOW + 51_000, optional: true }
    game.log.push(
      { at: 9, type: 'turn', seat: ids[0], drew: false },
      { at: 10, type: 'play', seat: ids[0], card: card('c98', 'burn'), target: ids[1] },
      {
        at: 11,
        type: 'burned',
        seat: ids[1],
        cards: [card('c60', 'scavenge'), card('c61', 'purify'), card('c62', 'burgle')],
      },
    )
  }
  if (shield) {
    const yours = game.log.findIndex((entry) => entry.type === 'play' && entry.seat === ids[0])
    const plays = game.seats[0].inFront.map((laid, k): LogEntry => ({
      at: game.log[yours + k].at,
      type: 'play',
      seat: ids[0],
      card: laid,
    }))
    game.log.splice(yours, plays.length, ...plays)
  }
  if (more) {
    game.phase = { kind: 'play', deadline: PREVIEW_NOW + 42_000, optional: true }
    game.log.push(
      { at: 9, type: 'turn', seat: ids[0], drew: true },
      { at: 10, type: 'play', seat: ids[0], card: rush(), target: ids[2] },
      { at: 11, type: 'took', seat: ids[0], from: ids[2], count: 1, cards: [hand[0]] },
    )
  }
  if (choice) {
    game.phase = previewChoice(ids, choice, hand)
    const played = game.phase.played
    game.log.push({ at: 9, type: 'play', ...played }, ...(CHOICE_LOGS[choice]?.(ids) ?? []))
  }
  const names = Object.fromEntries(
    ids.map((id, i) => [id, kitties && i > 0 ? PREVIEW_KITTIES[i - 1] : PREVIEW_NAMES[i]]),
  )
  return { game, names, kitties: kitties ? ids.slice(1) : [] } satisfies PreviewGame
}

const card = (id: string, kind: string): Card => ({ id, kind })
// The top card, then older plays and burned cards under it, a full-art copy among them.
function pileUnder(top: Card, count: number): Card[] {
  const under = Array.from({ length: Math.max(0, count - 1) }, (_, i): Card =>
    i === 2
      ? { ...card(`c${200 + i}`, SHIELD_KIND), art: 'full' }
      : card(`c${200 + i}`, KINDS[(i * 5 + 3) % KINDS.length]),
  )
  return count > 0 ? [top, ...under] : []
}
const rush = (): Card => ({ ...card('c96', 'adrenaline-rush'), art: 'full' })
// Magpie's first is a full-art copy, so the shield previews show both faces. Two at once come from
// No Retreat's second play.
const shieldsAt = (i: number, two: boolean): Card[] => {
  const first: Card = { ...card(`c7${i}`, SHIELD_KIND), ...(i === 1 ? { art: 'full' } : {}) }
  return two && i < 2 ? [first, card(`c7${i + 6}`, SHIELD_KIND)] : [first]
}
const kindFor = (effect: string) => CARD_DEFS.find((def) => def.effect.type === effect)!.kind
const CANCEL_KIND = kindFor('cancel')
const COUNTER_KIND = kindFor('reflect')
const DOUBLE_KIND = kindFor('double')
const SHIELD_KIND = kindFor('shield')
const COMBO_KIND = kindFor('combo')
const RECYCLE_KIND = kindFor('all-discard')
const EXPLODE_KIND = kindFor('explode')
export const PREVIEW_FIRST_TARGET = 'p2'
const NO_MARKS = { skipNext: false, extraTurns: 0, noDraw: false, turnPlays: 1 }
const PREVIEW_CONFIG = {
  turnMs: 60_000,
  windowMs: 7_000,
  choiceMs: 15_000,
  faceUpChoiceMs: 60_000,
  ownChoiceMs: 60_000,
  botDelayMs: 1_500,
}
// Magpie is under No Retreat, Fox skips their next turn and Raven has an extra turn coming.
const PREVIEW_MARKS: Partial<typeof NO_MARKS>[] = [
  {},
  { noDraw: true, turnPlays: 2 },
  { skipNext: true },
  { extraTurns: 1 },
  {},
  {},
]
export const PREVIEW_NOW = 1_000_000
export const PREVIEW_ROOM = { id: 'r1', code: 'KTRWM', name: 'Fox’s room', isPublic: true }

export type PreviewRoomList = 'rooms' | 'rooms-empty' | 'rooms-20' | 'rooms-down'

function chatLog([me, , fox, raven, otter, badger]: string[]): LogEntry[] {
  const play = (seat: string, kind: string, target?: string): LogEntry => ({
    at: 1,
    type: 'play',
    seat,
    card: card(`l-${seat}`, kind),
    target,
  })
  return [
    play(raven, 'giant-shield'),
    play(otter, 'corpse-explosion', badger),
    {
      at: 2,
      type: 'burned',
      seat: badger,
      cards: ['scavenge', 'purify', 'raise-dead'].map((kind, i) => card(`b${i}`, kind)),
    },
    play(fox, 'burgle', me),
    { at: 4, type: 'alibi', seat: me, card: card('l-me', CANCEL_KIND) },
  ]
}

// What people say while chatLog happens, and in a lobby. p0 or p1 is you.
export function previewSaid(where: 'game' | 'lobby'): ChatMessage[] {
  const said: [by: string, name: string, line: number, text: string, watching?: true][] =
    where === 'lobby'
      ? [
          ['p2', 'Magpie', 0, 'one more game?'],
          ['p1', 'Wren', 0, 'waiting for Fox'],
          ['p2', 'Magpie', 0, 'ok, 5 minutes'],
        ]
      : [
          ['p3', 'Raven', 1, 'nobody touch me'],
          ['p5', 'Badger', 3, 'not my Raise Dead!!'],
          ['p0', 'Wren', 3, 'rip'],
          ['p2', 'Fox', 4, 'sorry, had to be you'],
          ['p0', 'Wren', 5, 'nice try'],
          ['p6', 'Heron', 5, 'saw that coming', true],
        ]
  return said.map(([by, name, line, text, watching], i) => ({
    n: i + 1,
    by,
    name,
    ...(watching ? { watching } : {}),
    game: 1,
    line,
    text,
  }))
}

const LONGEST = 'W'.repeat(16)
const listed = (code: string, by: string, seats: number, extra: Partial<RoomSummary> = {}) => ({
  code,
  name: `${by}’s room`,
  host: by,
  seats,
  playing: false,
  ...extra,
})

// Null when the server can't be reached. The full list holds the longest names there can be.
export function previewRooms(list: PreviewRoomList): RoomsReply | null {
  if (list === 'rooms-down') return null
  const totals = { people: 0, games: 0, lobbies: 0 }
  if (list === 'rooms-empty') return { rooms: [], full: false, totals }
  const rooms = [
    listed('BCDFG', 'Badger', 5),
    listed('CDFGH', 'Heron', 3),
    listed('DFGHJ', 'Otter', 2, { host: 'Lynx' }),
    listed('FGHJK', 'Raven', 1),
    listed('GHJKL', 'Fox', 4, { playing: true }),
    listed('HJKLM', 'Magpie', 6, { playing: true }),
    listed('JKLMN', 'Owl', 6),
  ]
  if (list === 'rooms') return { rooms, full: false, totals }
  const long = Array.from({ length: 13 }, (_, i) =>
    listed(`KLMN${'BCDFGHJKLMNPQ'[i]}`, LONGEST, i < 4 ? 1 : 6, {
      name: `${LONGEST}’s room${i === 0 ? '' : ` ${i + 1}`}`,
      playing: i > 8,
    }),
  )
  return { rooms: [...rooms.slice(0, 4), ...long, ...rooms.slice(4)], full: true, totals }
}

function previewWindow(ids: string[]): PlayerView['phase'] {
  return {
    kind: 'window',
    played: { seat: ids[1], card: card('c93', 'burgle'), target: ids[0] },
    alibis: [{ seat: ids[2], card: card('c94', CANCEL_KIND) }],
    deadline: PREVIEW_NOW + 4_000,
  }
}

function previewCounter(ids: string[]): Extract<PlayerView['phase'], { kind: 'window' }> {
  return {
    kind: 'window',
    played: { seat: ids[2], card: card('c93', 'burgle'), target: ids[0] },
    alibis: [],
    deadline: PREVIEW_NOW + 5_000,
  }
}

function marksLog(ids: string[]): LogEntry[] {
  const [, magpie, fox, raven] = ids
  return [
    { at: 10, type: 'play', seat: magpie, card: card('c80', kindFor('no-retreat')) },
    { at: 11, type: 'marked', seat: magpie, mark: 'no-retreat' },
    { at: 12, type: 'play', seat: magpie, card: card('c81', kindFor('take-skip')), target: fox },
    { at: 13, type: 'took', seat: magpie, from: fox, count: 1 },
    { at: 14, type: 'marked', seat: fox, mark: 'skip' },
    { at: 15, type: 'play', seat: raven, card: card('c82', kindFor('extra-turn')) },
    { at: 16, type: 'marked', seat: raven, mark: 'extra-turn' },
  ]
}

const YOUR_PLAYS: readonly PreviewChoice[] = [
  'pickpocket',
  'rarity',
  'blind',
  'explosion',
  'loot-again',
]

const CHOICE_PLAYS: Record<PreviewChoice, (ids: string[]) => PlayedView> = {
  pickpocket: (ids) => ({ seat: ids[0], card: card('c95', 'pickpocket'), target: ids[2] }),
  give: (ids) => ({ seat: ids[1], card: card('c95', 'city-tax') }),
  rarity: (ids) => ({ seat: ids[0], card: card('c95', 'looting-spree'), target: ids[2] }),
  wait: (ids) => ({ seat: ids[1], card: card('c95', 'pickpocket'), target: ids[2] }),
  discard: (ids) => ({ seat: ids[1], card: card('c95', RECYCLE_KIND) }),
  blind: (ids) => ({ seat: ids[0], card: card('c95', 'burgle'), target: ids[2] }),
  explosion: (ids) => ({ seat: ids[0], card: card('c95', EXPLODE_KIND) }),
  'loot-again': (ids) => ({ seat: ids[0], card: card('c95', 'looting-spree'), target: ids[2] }),
  'blind-wait': (ids) => ({ seat: ids[1], card: card('c95', 'burgle'), target: ids[0] }),
}

// What happened between the play and the pick now open.
const CHOICE_LOGS: Partial<Record<PreviewChoice, (ids: string[]) => LogEntry[]>> = {
  explosion: ([you, magpie, fox, , otter]) => {
    const boom = card('c95', EXPLODE_KIND)
    return [
      { at: 10, type: 'explosion', seat: you, card: boom, round: 1 },
      { at: 11, type: 'burned', seat: magpie, cards: [card('c30', 'scavenge')] },
      { at: 11, type: 'burned', seat: fox, cards: [card('c31', 'burn')] },
      { at: 11, type: 'burned', seat: otter, cards: [card('c32', 'pickpocket')] },
      { at: 11, type: 'explosion', seat: you, card: boom, round: 2 },
    ]
  },
  'loot-again': ([you, , fox]) => [
    { at: 10, type: 'took', seat: you, from: fox, count: 1, cards: [card('c33', 'burgle')] },
  ],
}

function previewChoice(ids: string[], choice: PreviewChoice, hand: Card[]) {
  const played = CHOICE_PLAYS[choice](ids)
  const own = choice === 'give' || choice === 'discard'
  const deadline = PREVIEW_NOW + (own ? 252_000 : 11_000)
  const strike = { seat: played.seat, ...(played.target ? { target: played.target } : {}) }
  const phase = { kind: 'choice' as const, played, strike, deadline }
  const one = (seat: string, count: number, answered = false) => ({
    seat,
    kind: 'cards' as const,
    count,
    own,
    answered,
  })
  switch (choice) {
    case 'pickpocket': {
      const cards = ['c41', 'c44', 'c47', 'c52', 'c58'].map((id, i) =>
        card(id, KINDS[(i * 3) % KINDS.length]),
      )
      const mine = { kind: 'cards' as const, count: 1, from: ids[2], cards }
      return { ...phase, choices: [one(ids[0], 1)], mine }
    }
    case 'give': {
      // Raven is shielded and Badger is out, so neither gives; Fox has already picked.
      const givers = ids.filter((_, i) => i !== 1 && i !== 3 && i !== 5)
      const choices = givers.map((id) => one(id, 1, id === ids[2]))
      return {
        ...phase,
        choices,
        mine: { kind: 'cards' as const, count: 1, from: ids[0], cards: hand },
      }
    }
    case 'rarity': {
      const choices = [
        { seat: ids[0], kind: 'rarity' as const, count: 1, own: false, answered: false },
      ]
      const mine = { kind: 'rarity' as const, from: ids[2], options: RARITIES.slice() }
      return { ...phase, choices, mine }
    }
    case 'wait':
      return { ...phase, choices: [one(ids[2], 1)] }
    case 'blind':
    case 'blind-wait': {
      const [picker, from] = choice === 'blind' ? [ids[0], ids[2]] : [ids[1], ids[0]]
      const blind = { seat: picker, kind: 'blind' as const, count: 2, own: false, answered: false }
      const size = choice === 'blind' ? COUNTS[1] : hand.length
      const picks = [{ from, count: 2, size }]
      const mine = choice === 'blind' ? { kind: 'blind' as const, picks, discard: false } : null
      return { ...phase, choices: [{ ...blind, from }], ...(mine ? { mine } : {}) }
    }
    case 'explosion': {
      // Raven is shielded and Otter has no cards left, so only Magpie and Fox are hit.
      const victims = [ids[1], ids[2]]
      const choices = victims.map((from) => ({
        seat: ids[0],
        kind: 'blind' as const,
        count: 1,
        own: false,
        answered: false,
        from,
        discard: true as const,
      }))
      const picks = victims.map((from, i) => ({ from, count: 1, size: COUNTS[i] }))
      return { ...phase, choices, mine: { kind: 'blind' as const, picks, discard: true }, round: 2 }
    }
    case 'loot-again': {
      const choices = [
        { seat: ids[0], kind: 'rarity' as const, count: 1, own: false, answered: false },
      ]
      const mine = { kind: 'rarity' as const, from: ids[2], options: RARITIES.slice() }
      return { ...phase, choices, mine, again: true as const }
    }
    case 'discard': {
      const discarders = ids.filter((_, i) => i !== 3 && i !== 5)
      const choices = discarders.map((id) => one(id, 1, id === ids[2]))
      return {
        ...phase,
        choices,
        mine: { kind: 'cards' as const, count: 1, from: ids[0], cards: hand },
      }
    }
  }
}

function twoPlayerLog([you, other]: string[]): LogEntry[] {
  return [
    { at: 0, type: 'turn', seat: you, drew: true },
    { at: 1, type: 'play', seat: you, card: card('c91', 'burgle'), target: other },
    {
      at: 2,
      type: 'took',
      seat: you,
      from: other,
      count: 2,
      cards: [card('c3', 'city-tax'), card('c7', 'raise-dead')],
    },
    { at: 3, type: 'turn', seat: other, drew: true },
  ]
}

function previewLog(ids: string[], window: boolean): LogEntry[] {
  const [you, next, third] = ids
  const extra: LogEntry[] = window
    ? [
        { at: 7, type: 'play', seat: next, card: card('c93', 'burgle'), target: you },
        { at: 8, type: 'alibi', seat: third, card: card('c94', CANCEL_KIND) },
      ]
    : []
  return [
    { at: 0, type: 'play', seat: third, card: card('c90', 'burn'), target: next },
    { at: 1, type: 'alibi', seat: next, card: card('c92', CANCEL_KIND) },
    { at: 2, type: 'cancelled', seat: third, card: card('c90', 'burn') },
    { at: 3, type: 'turn', seat: you, drew: true },
    { at: 4, type: 'play', seat: you, card: card('c91', 'burgle'), target: third },
    {
      at: 5,
      type: 'took',
      seat: you,
      from: third,
      count: 2,
      cards: [card('c3', 'city-tax'), card('c7', 'raise-dead')],
    },
    { at: 6, type: 'turn', seat: next, drew: true },
    ...extra,
  ]
}

export type PreviewOver = 'lost' | 'tie' | 'host' | 'watch'

interface OverSetup {
  players: number
  counts: number[]
  finishOrder: string[][]
  winners: string[]
  tie: boolean
  host: string
  // Someone who joined after the game ended, seated for the next one.
  newcomer: boolean
}

const OVER: Record<PreviewOver, OverSetup> = {
  lost: {
    players: 4,
    counts: [0, 0, 3, 0],
    finishOrder: [['p1', 'p3'], ['p0']],
    winners: ['p2'],
    tie: false,
    host: 'p2',
    newcomer: false,
  },
  tie: {
    players: 4,
    counts: [0, 0, 0, 0],
    finishOrder: [['p3'], ['p1'], ['p0', 'p2']],
    winners: ['p0', 'p2'],
    tie: true,
    host: 'p2',
    newcomer: false,
  },
  host: {
    players: 4,
    counts: [2, 0, 0, 0],
    finishOrder: [['p2'], ['p1', 'p3']],
    winners: ['p0'],
    tie: false,
    host: 'p0',
    newcomer: true,
  },
  watch: {
    players: 6,
    counts: [0, 0, 0, 4, 0, 0],
    finishOrder: [['p0'], ['p5'], ['p1'], ['p2'], ['p4']],
    winners: ['p3'],
    tie: false,
    host: 'p0',
    newcomer: false,
  },
}

export interface PreviewOverGame extends PreviewGame {
  // For the lobby's next game, not the table: the table names no host.
  hostId: string
  people: { id: string; nickname: string; status: 'seated' | 'watching' }[]
  you: { id: string; nickname: string; status: 'seated' | 'watching' }
}

export function previewOver(variant: PreviewOver): PreviewOverGame {
  const setup = OVER[variant]
  const watching = variant === 'watch'
  const ids = Array.from({ length: setup.players }, (_, i) => `p${i}`)
  const names = Object.fromEntries(ids.map((id, i) => [id, PREVIEW_NAMES[i]]))
  const hand = Array.from({ length: setup.counts[0] }, (_, i) => card(`c${i + 1}`, kindAt(i)))
  const log: LogEntry[] = [
    ...setup.finishOrder.map((seats, i): LogEntry => ({ at: 20 + i, type: 'out', seats })),
    { at: 30, type: 'over', winners: setup.winners, tie: setup.tie },
  ]
  const game: PlayerView = {
    you: watching ? null : 'p0',
    hand: watching ? null : hand,
    seats: ids.map((id, i) => ({
      id,
      cardCount: setup.counts[i],
      out: setup.counts[i] === 0,
      shielded: false,
      inFront: [],
      away: false,
      ...NO_MARKS,
    })),
    discard: pileUnder(card('c92', 'giant-shield'), 40),
    drawCount: 0,
    turn: { seat: ids[0], bonusPlays: 0 },
    finishOrder: setup.finishOrder,
    phase: { kind: 'over', winners: setup.winners, tie: setup.tie },
    log,
    config: PREVIEW_CONFIG,
  }
  const people = ids.map((id) => ({ id, nickname: names[id], status: 'seated' as const }))
  if (setup.newcomer) people.push({ id: 'p8', nickname: 'Stoat', status: 'seated' })
  const you = watching
    ? { id: 'p9', nickname: 'Stoat', status: 'watching' as const }
    : { id: 'p0', nickname: names.p0, status: 'seated' as const }
  return { game, names, hostId: setup.host, people: watching ? [...people, you] : people, you }
}

const MOTION_SCRIPTS = {
  cards: motionScript,
  deal: dealScript,
  'force-field': forceFieldScript,
  'force-fields': forceFieldsScript,
  stolen: stolenScript,
}
export type MotionScript = keyof typeof MOTION_SCRIPTS

export type PreviewSetup =
  | { kind: 'cards' }
  | { kind: 'motion'; script: MotionScript; players?: number }
  | { kind: 'how-to-play' }
  | { kind: 'lobby'; me: string; isPublic: boolean }
  | { kind: 'rooms'; list: PreviewRoomList; removed?: boolean }
  | { kind: 'invite'; to: RoomSummary | null }
  | { kind: 'move'; to: RoomSummary }
  | { kind: 'table'; players: number; options: PreviewOptions }
  | { kind: 'over'; variant: PreviewOver }

const CHOICE_MODES: Partial<Record<string, PreviewChoice>> = {
  choice: 'pickpocket',
  pickpocket: 'pickpocket',
  give: 'give',
  discard: 'discard',
  rarity: 'rarity',
  'pick-wait': 'wait',
  blind: 'blind',
  'blind-explosion': 'explosion',
  'loot-again': 'loot-again',
  'blind-wait': 'blind-wait',
}

const OVER_MODES: Partial<Record<string, PreviewOver>> = {
  over: 'lost',
  'over-tie': 'tie',
  'over-host': 'host',
  'over-watch': 'watch',
}

export function previewSetup(mode: string): PreviewSetup {
  const table = (players: number, options: PreviewOptions = {}): PreviewSetup => ({
    kind: 'table',
    players,
    options,
  })
  if (mode === 'cards') return { kind: 'cards' }
  if (mode === 'motion') return { kind: 'motion', script: 'cards' }
  if (mode === 'stolen') return { kind: 'motion', script: 'stolen' }
  if (mode === 'deal') return { kind: 'motion', script: 'deal' }
  if (mode === 'deal-6') return { kind: 'motion', script: 'deal', players: 6 }
  if (mode === 'force-field') return { kind: 'motion', script: 'force-field' }
  const fields = /^force-field-([2-6])$/.exec(mode)
  if (fields) return { kind: 'motion', script: 'force-fields', players: Number(fields[1]) }
  if (mode === 'how-to-play') return { kind: 'how-to-play' }
  if (mode === 'your-turn') return table(4, { yours: true })
  if (mode === 'hand') return table(4, { handSize: 20, nextCount: 16 })
  if (mode === 'huge') return table(4, { handSize: 45, nextCount: 30 })
  if (mode === 'watch') return table(6, { watching: true })
  if (mode === 'window') return table(4, { window: true })
  if (mode === 'counter') return table(4, { counter: true })
  if (mode === 'chat') return table(6, { chat: true })
  if (mode === 'marks') return table(6, { marks: true })
  if (mode === 'lobby') return { kind: 'lobby', me: 'Wren', isPublic: true }
  if (mode === 'lobby-private') return { kind: 'lobby', me: 'Wren', isPublic: false }
  if (mode === 'lobby-guest') return { kind: 'lobby', me: 'Magpie', isPublic: false }
  if (mode === 'removed') return { kind: 'rooms', list: 'rooms', removed: true }
  if (mode === 'invite') return { kind: 'invite', to: listed('CDFGH', 'Heron', 3) }
  if (mode === 'invite-watch') {
    return { kind: 'invite', to: listed('CDFGH', LONGEST, 6, { playing: true }) }
  }
  if (mode === 'invite-closed') return { kind: 'invite', to: null }
  if (mode === 'move') return { kind: 'move', to: listed('CDFGH', 'Heron', 3) }
  if (mode === 'rooms' || mode === 'rooms-empty' || mode === 'rooms-20' || mode === 'rooms-down')
    return { kind: 'rooms', list: mode }
  if (mode === 'pair') return table(4, { pair: true })
  if (mode === 'target') return table(6, { target: true })
  if (mode === 'kitties') return table(6, { kitties: true })
  if (mode === 'kitties-target') return table(6, { kitties: true, target: true })
  if (mode === 'combo') return table(4, { combo: true })
  if (mode === 'more') return table(4, { more: true })
  if (mode === 'retreat') return table(4, { retreat: true })
  if (mode === 'shield') return table(6, { shield: true })
  if (mode === 'discard-pile') return table(4, { discardShown: 15 })
  if (mode === 'discard-pile-empty') return table(4, { discardShown: 0 })
  const shields = /^shield-([2-5])$/.exec(mode)
  if (shields) return table(Number(shields[1]), { shield: true })
  const over = OVER_MODES[mode]
  if (over) return { kind: 'over', variant: over }
  const choice = CHOICE_MODES[mode]
  if (choice === 'explosion') return table(5, { choice })
  if (choice) return table(4, { choice })
  return table(Math.min(6, Math.max(2, Number.parseInt(mode, 10) || 6)))
}

export function previewMotion(script: MotionScript = 'cards', players = 4) {
  return MOTION_SCRIPTS[script](previewGame(players), PREVIEW_NOW)
}

export function previewView(mode: string): PlayerView | null {
  const setup = previewSetup(mode)
  if (setup.kind === 'motion') return previewMotion(setup.script, setup.players).beats[0].game
  if (setup.kind === 'over') return previewOver(setup.variant).game
  if (setup.kind === 'table') return previewGame(setup.players, setup.options).game
  return null
}
