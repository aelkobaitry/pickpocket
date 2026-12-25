import {
  RARITIES,
  canDouble,
  cardDef,
  isCancelCard,
  isCardKind,
  isCounterCard,
  isDoubleCard,
} from './cards.js'
import type { Rarity } from './cards.js'
import type { Card, DeckList } from './deck.js'
import { dealGame, inIdOrder } from './deck.js'
import { nextInt, pickSome, seedFrom } from './rng.js'
import type {
  Action,
  ActionResult,
  AlibiAction,
  ArrangeAction,
  BlindChoice,
  CardChoice,
  Choice,
  ChooseAction,
  ChooseCardsAction,
  ChooseSpotsAction,
  CounterAction,
  EndTurnAction,
  GameConfig,
  GameState,
  Phase,
  PickRarityAction,
  PlayAction,
  Played,
  Seat,
  SetAwayAction,
  Step,
  Strike,
} from './types.js'
import { DEFAULT_GAME_CONFIG, RULES } from './types.js'
import { canCounterAmong, hitSeatsAmong, windowOutcome } from './window.js'

export function newGame(
  seatIds: readonly string[],
  seed: readonly number[],
  now: number,
  deck: DeckList,
  config: Partial<GameConfig> = {},
  kitties: readonly string[] = [],
): GameState {
  if (seatIds.some((id) => id.length === 0) || new Set(seatIds).size !== seatIds.length) {
    throw new RangeError('Seat ids must be unique and non-empty')
  }
  const full: GameConfig = { ...DEFAULT_GAME_CONFIG, ...config }
  const [deal, afterDeal] = dealGame(seatIds.length, deck, seedFrom(seed), full)
  const [first, rng] = nextInt(afterDeal, seatIds.length)
  const state: GameState = {
    rules: RULES,
    config: full,
    seats: seatIds.map((id, i) => ({
      id,
      hand: deal.hands[i],
      out: false,
      shielded: false,
      inFront: [],
      away: false,
      skipNext: false,
      extraTurns: 0,
      plannedTurns: 0,
      firstTurnOver: false,
      noDraw: false,
      turnPlays: 1,
      ...(kitties.includes(id) ? { kitty: true as const } : {}),
    })),
    drawPile: deal.drawPile,
    discard: [],
    turn: { seat: first, bonusPlays: 0 },
    phase: { kind: 'play', deadline: now },
    rng,
    log: [],
    logStart: 0,
    finishOrder: [],
  }
  startTurn(state, first, now)
  return state
}

export function isCurrentGame(value: unknown): value is GameState {
  const game = value as Partial<GameState> | null
  if (typeof game !== 'object' || game === null || game.rules !== RULES) return false
  if (!Array.isArray(game.seats) || !Array.isArray(game.drawPile) || !Array.isArray(game.discard)) {
    return false
  }
  const cards = [
    ...game.seats.flatMap((s) => [...(s.hand ?? [null]), ...(s.inFront ?? [null])]),
    ...game.drawPile,
    ...game.discard,
  ]
  return cards.every((card) => isCardKind((card as Card | null)?.kind))
}

export function legalTargets(state: GameState, seatId: string): string[] {
  return legalTargetsAmong(state.seats, seatId)
}

// Takes a view's seats as well as the state's, so the table offers the targets the engine accepts.
export function legalTargetsAmong(
  seats: readonly Pick<Seat, 'id' | 'out' | 'shielded'>[],
  seatId: string,
): string[] {
  return seats.filter((s) => s.id !== seatId && !s.out && !s.shielded).map((s) => s.id)
}

export function applyAction(state: GameState, action: Action, now: number): ActionResult {
  const current = advance(state, now)
  switch (action.type) {
    case 'play':
      return play(current, action, now)
    case 'endTurn':
      return endTurn(current, action, now)
    case 'alibi':
      return alibi(current, action, now)
    case 'counter':
      return counter(current, action, now)
    case 'choose':
      return choose(current, action, now)
    case 'pickRarity':
      return pickRarity(current, action, now)
    case 'setAway':
      return setAway(current, action, now)
    case 'arrange':
      return arrange(current, action)
    default:
      return { ok: false, error: 'unknown-action' }
  }
}

export function advance(state: GameState, now: number): GameState {
  if (!isDue(state.phase, now)) return state
  const draft = draftOf(state)
  while (isDue(draft.phase, now)) {
    const phase = draft.phase
    if (phase.kittyAt !== undefined) {
      moveKitties(draft, phase, phase.kittyAt)
    } else if (phase.kind === 'play' && phase.optional) {
      passTurn(draft, phase.deadline, true)
    } else if (phase.kind === 'play') {
      // A seat that let a whole turn run out is played fast until its player is heard from again.
      draft.seats[draft.turn.seat].away = true
      autoPlay(draft, phase.deadline)
    } else if (phase.kind === 'window') closeWindow(draft, phase, phase.deadline)
    else {
      markMissedOwnPicks(draft, phase)
      finishChoice(draft, phase, phase.deadline)
    }
  }
  return draft
}

// Clearing kittyAt first is what makes each move happen once, whoever's request gets here first.
function moveKitties(draft: GameState, phase: TimedPhase, at: number): void {
  delete phase.kittyAt
  if (phase.kind === 'play') kittyPlay(draft, at)
  else if (phase.kind === 'window') answerForKitties(draft, phase, at)
  else {
    for (const [i, choice] of phase.choices.entries()) {
      if (choice.picked === undefined && seatById(draft, choice.seat).kitty) {
        phase.choices[i] = randomPick(draft, choice)
      }
    }
    if (waitsOnlyOnAway(draft, phase)) finishChoice(draft, phase, at)
  }
}

// The owner's rule: only a kitty the card would hit may answer it, and it does so half the time.
function answerForKitties(draft: GameState, phase: WindowPhase, at: number): void {
  for (const id of hitSeatsAmong(draft.seats, phase.played, phase.alibis)) {
    const seat = seatById(draft, id)
    const answers = seat.hand.filter((c) => isCancelCard(c.kind) || isCounterCard(c.kind))
    if (!seat.kitty || answers.length === 0) continue
    let roll: number
    ;[roll, draft.rng] = nextInt(draft.rng, 2)
    if (roll === 0) continue
    ;[roll, draft.rng] = nextInt(draft.rng, answers.length)
    const card = answers[roll]
    addAnswer(draft, phase, seat, card, isCancelCard(card.kind) ? 'alibi' : 'counter', at)
    return
  }
}

type TimedPhase = Exclude<Phase, { kind: 'over' }>
type WindowPhase = Extract<Phase, { kind: 'window' }>
type ChoicePhase = Extract<Phase, { kind: 'choice' }>

// The owner's away rule: letting an own-hand pick run out counts as a missed turn, so a player
// who walked off doesn't hold up each later pick for its full length.
function markMissedOwnPicks(draft: GameState, phase: ChoicePhase): void {
  for (const choice of phase.choices) {
    if (choice.picked === undefined && choice.kind === 'cards' && choice.pickFrom === 'own-hand') {
      seatById(draft, choice.seat).away = true
    }
  }
}

function isDue(phase: Phase, now: number): phase is TimedPhase {
  return phase.kind !== 'over' && (phase.kittyAt ?? phase.deadline) <= now
}

function turnSeatOf(state: GameState, seatId: string): Seat | ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'play') return { ok: false, error: 'wrong-phase' }
  const seat = state.seats.find((s) => s.id === seatId)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (state.seats[state.turn.seat] !== seat) return { ok: false, error: 'not-your-turn' }
  return seat
}

function play(state: GameState, action: PlayAction, now: number): ActionResult {
  const seat = turnSeatOf(state, action.seat)
  if ('ok' in seat) return seat
  const card = seat.hand.find((c) => c.id === action.cardId)
  if (!card) return { ok: false, error: 'card-not-in-hand' }
  let wield: Card | undefined
  if (action.with !== undefined) {
    if (action.with === card.id) return { ok: false, error: 'duplicate-card' }
    wield = seat.hand.find((c) => c.id === action.with)
    if (!wield) return { ok: false, error: 'card-not-in-hand' }
    if (!isDoubleCard(wield.kind)) return { ok: false, error: 'not-a-double-card' }
    if (!canDouble(card.kind)) return { ok: false, error: 'bad-partner' }
  }

  const def = cardDef(card.kind)
  if (def.targeting === 'player') {
    if (!def.secondTarget && action.secondTarget !== undefined) {
      return { ok: false, error: 'no-target-allowed' }
    }
    const legal = legalTargets(state, seat.id)
    // The rules let the second player be the first one again.
    for (const target of def.secondTarget
      ? [action.target, action.secondTarget]
      : [action.target]) {
      if (target === undefined) {
        if (legal.length > 0) return { ok: false, error: 'target-required' }
      } else if (!legal.includes(target)) {
        return { ok: false, error: 'illegal-target' }
      }
    }
  } else if (action.target !== undefined || action.secondTarget !== undefined) {
    return { ok: false, error: 'no-target-allowed' }
  }

  const draft = draftOf(state)
  const played = toPlayed(seat.id, card, action.target, action.secondTarget)
  playCard(draft, wield ? { ...played, with: wield } : played, now, false)
  return { ok: true, state: draft }
}

function endTurn(state: GameState, action: EndTurnAction, now: number): ActionResult {
  const seat = turnSeatOf(state, action.seat)
  if ('ok' in seat) return seat
  if (state.phase.kind !== 'play' || !state.phase.optional) return { ok: false, error: 'must-play' }
  const draft = draftOf(state)
  passTurn(draft, now, false)
  return { ok: true, state: draft }
}

function alibi(state: GameState, action: AlibiAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'window') return { ok: false, error: 'wrong-phase' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (seat.out) return { ok: false, error: 'seat-out' }
  const card = seat.hand.find((c) => c.id === action.cardId)
  if (!card) return { ok: false, error: 'card-not-in-hand' }
  if (!isCancelCard(card.kind)) return { ok: false, error: 'not-a-cancel-card' }
  return answerWindow(state, seat.id, card, 'alibi', now)
}

function counter(state: GameState, action: CounterAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'window') return { ok: false, error: 'wrong-phase' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (seat.out) return { ok: false, error: 'seat-out' }
  const card = seat.hand.find((c) => c.id === action.cardId)
  if (!card) return { ok: false, error: 'card-not-in-hand' }
  if (!isCounterCard(card.kind)) return { ok: false, error: 'not-a-counter-card' }
  const { played, alibis } = state.phase
  if (!canCounterAmong(state.seats, played, alibis, seat.id)) {
    return { ok: false, error: 'not-targeted' }
  }
  return answerWindow(state, seat.id, card, 'counter', now)
}

function answerWindow(
  state: GameState,
  seatId: string,
  card: Card,
  type: 'alibi' | 'counter',
  now: number,
): ActionResult {
  const draft = draftOf(state)
  addAnswer(draft, draft.phase as WindowPhase, seatById(draft, seatId), card, type, now)
  return { ok: true, state: draft }
}

function addAnswer(
  draft: GameState,
  phase: WindowPhase,
  seat: Seat,
  card: Card,
  type: 'alibi' | 'counter',
  at: number,
): void {
  seat.hand = seat.hand.filter((c) => c.id !== card.id)
  draft.discard.push(card)
  draft.log.push({ at, type, seat: seat.id, card })
  openWindow(draft, phase.played, [...phase.alibis, { seat: seat.id, card }], at)
}

// Who the card hits is public, so kittyAt never shows whether a kitty holds an answer.
function openWindow(draft: GameState, played: Played, alibis: Played[], at: number): void {
  const hit = hitSeatsAmong(draft.seats, played, alibis)
  const { windowMs } = draft.config
  draft.phase = {
    kind: 'window',
    played,
    alibis,
    deadline: at + windowMs,
    ...kittyAt(
      draft,
      hit.map((id) => seatById(draft, id)),
      at,
      windowMs,
    ),
  }
}

function kittyAt(
  draft: GameState,
  movers: readonly Seat[],
  openedAt: number,
  length: number,
): { kittyAt?: number } {
  if (!movers.some((s) => s.kitty)) return {}
  return { kittyAt: openedAt + Math.min(length / 2, draft.config.kittyMs) }
}

function openChoice(
  state: GameState,
  seatId: string,
  kind: Choice['kind'],
): { index: number } | ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'choice') return { ok: false, error: 'wrong-phase' }
  if (!state.seats.some((s) => s.id === seatId)) return { ok: false, error: 'unknown-seat' }
  const index = state.phase.choices.findIndex(
    (c) => c.seat === seatId && c.kind === kind && c.picked === undefined,
  )
  if (index < 0) return { ok: false, error: 'not-your-choice' }
  return { index }
}

function choose(state: GameState, action: ChooseAction, now: number): ActionResult {
  if ('spots' in action && action.spots !== undefined) return chooseSpots(state, action, now)
  const open = openChoice(state, action.seat, 'cards')
  if ('ok' in open) return open
  const choice = (state.phase as ChoicePhase).choices[open.index] as CardChoice
  const cardIds = (action as ChooseCardsAction).cardIds
  if (!Array.isArray(cardIds) || cardIds.length !== choice.count) {
    return { ok: false, error: 'wrong-count' }
  }
  if (new Set(cardIds).size !== cardIds.length) return { ok: false, error: 'duplicate-card' }
  const from = sourceOf(state, choice).hand
  if (!cardIds.every((id) => from.some((c) => c.id === id))) {
    return { ok: false, error: 'card-not-in-hand' }
  }
  return recordPick(state, open.index, cardIds.slice(), now)
}

// One action answers every face-down pick the seat has open, as Corpse Explosion opens several.
function chooseSpots(state: GameState, action: ChooseSpotsAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  if (state.phase.kind !== 'choice') return { ok: false, error: 'wrong-phase' }
  if (!state.seats.some((s) => s.id === action.seat)) return { ok: false, error: 'unknown-seat' }
  const phase = state.phase
  const open = phase.choices.flatMap((c, i) =>
    c.kind === 'blind' && c.seat === action.seat && c.picked === undefined ? [i] : [],
  )
  if (open.length === 0) return { ok: false, error: 'not-your-choice' }
  const spots: unknown = action.spots
  if (!Array.isArray(spots) || spots.length !== open.length) {
    return { ok: false, error: 'wrong-count' }
  }
  const picks: string[][] = []
  for (const [n, index] of open.entries()) {
    const choice = phase.choices[index] as BlindChoice
    const places: unknown = spots[n]
    if (!Array.isArray(places) || places.length !== choice.count) {
      return { ok: false, error: 'wrong-count' }
    }
    const hand = seatById(state, choice.from).hand
    if (!places.every((p) => Number.isInteger(p) && p >= 0 && p < hand.length)) {
      return { ok: false, error: 'bad-spot' }
    }
    if (new Set(places).size !== places.length) return { ok: false, error: 'duplicate-card' }
    picks.push(places.map((p: number) => hand[p].id))
  }
  const draft = draftOf(state)
  const choices = (draft.phase as ChoicePhase).choices
  for (const [n, index] of open.entries()) {
    choices[index] = { ...choices[index], picked: picks[n] } as Choice
  }
  if (waitsOnlyOnAway(draft, draft.phase as ChoicePhase)) {
    finishChoice(draft, draft.phase as ChoicePhase, now)
  }
  return { ok: true, state: draft }
}

function pickRarity(state: GameState, action: PickRarityAction, now: number): ActionResult {
  const open = openChoice(state, action.seat, 'rarity')
  if ('ok' in open) return open
  if (!RARITIES.includes(action.rarity)) return { ok: false, error: 'bad-rarity' }
  return recordPick(state, open.index, action.rarity, now)
}

function recordPick(
  state: GameState,
  index: number,
  picked: string[] | Rarity,
  now: number,
): ActionResult {
  const draft = draftOf(state)
  const phase = draft.phase as ChoicePhase
  phase.choices[index] = { ...phase.choices[index], picked } as Choice
  if (waitsOnlyOnAway(draft, phase)) finishChoice(draft, phase, now)
  return { ok: true, state: draft }
}

function setAway(state: GameState, action: SetAwayAction, now: number): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (typeof action.away !== 'boolean') return { ok: false, error: 'unknown-action' }
  if (seat.away === action.away) return { ok: true, state }

  const draft = draftOf(state)
  seatById(draft, seat.id).away = action.away
  if (!action.away) return { ok: true, state: draft }
  const phase = draft.phase
  if (phase.kind === 'play' && draft.seats[draft.turn.seat].id === seat.id) {
    phase.deadline = Math.min(phase.deadline, now + draft.config.botDelayMs)
  } else if (
    phase.kind === 'choice' &&
    phase.choices.some((c) => c.seat === seat.id && c.picked === undefined) &&
    waitsOnlyOnAway(draft, phase)
  ) {
    finishChoice(draft, phase, now)
  }
  return { ok: true, state: draft }
}

function arrange(state: GameState, action: ArrangeAction): ActionResult {
  if (state.phase.kind === 'over') return { ok: false, error: 'game-over' }
  const seat = state.seats.find((s) => s.id === action.seat)
  if (!seat) return { ok: false, error: 'unknown-seat' }
  if (seat.out) return { ok: false, error: 'seat-out' }
  const order: unknown = action.order
  if (
    !Array.isArray(order) ||
    !order.every((id) => typeof id === 'string') ||
    new Set(order).size !== order.length
  ) {
    return { ok: false, error: 'bad-order' }
  }
  // The order was set against the hand the player last saw; cards that changed since then
  // (played, taken, drawn) mustn't make the server throw the player's arrangement away.
  const byId = new Map(seat.hand.map((card) => [card.id, card]))
  const listed = (order as string[]).filter((id) => byId.has(id))
  const kept = new Set(listed)
  const next = [...listed.map((id) => byId.get(id)!), ...seat.hand.filter((c) => !kept.has(c.id))]
  if (next.every((card, i) => seat.hand[i] === card)) return { ok: true, state }
  const draft = draftOf(state)
  seatById(draft, seat.id).hand = next
  return { ok: true, state: draft }
}

function waitsOnlyOnAway(state: GameState, phase: ChoicePhase): boolean {
  return phase.choices
    .filter((c) => c.picked === undefined)
    .every((c) => seatById(state, c.seat).away)
}

// A turn that ran out: any card in the hand, by itself.
function autoPlay(draft: GameState, openedAt: number): void {
  playAtRandom(draft, drawOne(draft, draft.seats[draft.turn.seat].hand), openedAt, true)
}

// The owner's rule: a kitty plays a Dual Wield with another card, never alone while it has a choice.
function kittyPlay(draft: GameState, at: number): void {
  const { hand } = draft.seats[draft.turn.seat]
  const card = drawOne(draft, hand)
  const others = hand.filter((c) => !isDoubleCard(c.kind))
  if (!isDoubleCard(card.kind) || others.length === 0) {
    playAtRandom(draft, card, at, false)
    return
  }
  const partners = others.filter((c) => canDouble(c.kind))
  if (partners.length > 0) playAtRandom(draft, drawOne(draft, partners), at, false, card)
  else playAtRandom(draft, drawOne(draft, others), at, false)
}

function drawOne(draft: GameState, cards: readonly Card[]): Card {
  let index: number
  ;[index, draft.rng] = nextInt(draft.rng, cards.length)
  return cards[index]
}

function playAtRandom(
  draft: GameState,
  card: Card,
  openedAt: number,
  auto: boolean,
  wield?: Card,
): void {
  const seat = draft.seats[draft.turn.seat]
  const def = cardDef(card.kind)
  let target: string | undefined
  let second: string | undefined
  if (def.targeting === 'player') {
    const legal = legalTargets(draft, seat.id)
    if (legal.length > 0) {
      let pick: number
      ;[pick, draft.rng] = nextInt(draft.rng, legal.length)
      target = legal[pick]
      if (def.secondTarget) {
        ;[pick, draft.rng] = nextInt(draft.rng, legal.length)
        second = legal[pick]
      }
    }
  }
  const played = toPlayed(seat.id, card, target, second)
  playCard(draft, wield ? { ...played, with: wield } : played, openedAt, auto)
}

function playCard(draft: GameState, played: Played, openedAt: number, auto: boolean): void {
  const seat = seatById(draft, played.seat)
  const used = new Set([played.card.id, played.with?.id])
  seat.hand = seat.hand.filter((c) => !used.has(c.id))
  if (played.with) draft.discard.push(played.with)
  draft.discard.push(played.card)
  draft.log.push({
    at: openedAt,
    type: 'play',
    seat: played.seat,
    card: played.card,
    ...(played.target === undefined ? {} : { target: played.target }),
    ...(played.secondTarget === undefined ? {} : { secondTarget: played.secondTarget }),
    ...(played.with ? { with: played.with } : {}),
    ...(auto ? { auto } : {}),
  })
  // Every play opens the full window, so its timing never shows whether anyone holds a cancel card.
  openWindow(draft, played, [], openedAt)
}

function closeWindow(draft: GameState, phase: WindowPhase, at: number): void {
  const { played } = phase
  const outcome = windowOutcome(played, phase.alibis)
  if (!outcome.stands) {
    draft.log.push({ at, type: 'cancelled', seat: played.seat, card: played.card })
    continueTurn(draft, at)
    return
  }
  const { player, target, secondTarget, turned } = outcome
  const strike: Strike = {
    player,
    ...(target === undefined ? {} : { target }),
    ...(secondTarget === undefined ? {} : { secondTarget }),
    turned,
  }
  if (turned) {
    draft.log.push({
      at,
      type: 'turned',
      seat: player,
      ...(target ? { target } : {}),
      card: played.card,
    })
  }
  runStrike(draft, played, strike, played.with ? 1 : 0, at)
}

function runStrike(
  draft: GameState,
  played: Played,
  strike: Strike,
  repeats: number,
  openedAt: number,
): void {
  const def = cardDef(played.card.kind)
  // The extra play belongs to the turn, so a card turned back on its player gives it to nobody.
  if (def.mayPlay && !strike.turned) {
    draft.turn = { ...draft.turn, bonusPlays: draft.turn.bonusPlays + def.mayPlay }
  }
  proceed(draft, played, strike, repeats, begin(draft, played.card, strike, openedAt), openedAt)
}

// The picks a part of an effect needs (some already made, when there is nothing to choose),
// and what the effect does once they are in.
interface Stage {
  choices: Choice[]
  step?: Step
}

interface Settled {
  moved: Card[]
  from: string[]
  rarity?: Rarity
}

const NONE: Stage = { choices: [] }

function proceed(
  draft: GameState,
  played: Played,
  strike: Strike,
  repeats: number,
  stage: Stage,
  at: number,
): void {
  let current = stage
  for (;;) {
    const open = current.choices.filter((c) => c.picked === undefined)
    if (open.length > 0) {
      const allAway = open.every((c) => seatById(draft, c.seat).away)
      const own = open.some((c) => c.kind === 'cards' && c.pickFrom === 'own-hand')
      const faceUp = open.some((c) => c.kind === 'cards' && c.pickFrom !== 'own-hand')
      const { botDelayMs, ownChoiceMs, faceUpChoiceMs, choiceMs } = draft.config
      const length = allAway ? botDelayMs : own ? ownChoiceMs : faceUp ? faceUpChoiceMs : choiceMs
      draft.phase = {
        kind: 'choice',
        played,
        strike,
        repeats,
        choices: current.choices,
        ...(current.step ? { step: current.step } : {}),
        deadline: at + length,
        ...kittyAt(
          draft,
          open.map((c) => seatById(draft, c.seat)),
          at,
          length,
        ),
      }
      return
    }
    const settled = settle(draft, strike, current.choices, at)
    if (!current.step) {
      nextStrike(draft, played, strike, repeats, at)
      return
    }
    current = follow(draft, played.card, strike, current.step, settled, at)
  }
}

function nextStrike(
  draft: GameState,
  played: Played,
  strike: Strike,
  repeats: number,
  openedAt: number,
): void {
  if (repeats > 0)
    runStrike(draft, played, retarget(draft, played.card, strike), repeats - 1, openedAt)
  else continueTurn(draft, openedAt)
}

function retarget(draft: GameState, card: Card, strike: Strike): Strike {
  const def = cardDef(card.kind)
  if (strike.turned || def.targeting !== 'player') return strike
  const legal = legalTargets(draft, strike.player)
  const target = reaim(draft, legal, strike.target)
  const second = def.secondTarget ? reaim(draft, legal, strike.secondTarget) : undefined
  return {
    player: strike.player,
    ...(target === undefined ? {} : { target }),
    ...(second === undefined ? {} : { secondTarget: second }),
    turned: false,
  }
}

function reaim(draft: GameState, legal: string[], id: string | undefined): string | undefined {
  if (id !== undefined && legal.includes(id)) return id
  if (legal.length === 0) return undefined
  let pick: number
  ;[pick, draft.rng] = nextInt(draft.rng, legal.length)
  return legal[pick]
}

function begin(draft: GameState, card: Card, strike: Strike, at: number): Stage {
  const effect = cardDef(card.kind).effect
  const player = seatById(draft, strike.player)
  const target = hittable(draft, strike.target)
  const victims = () => (strike.turned ? (target ? [target] : []) : othersIn(draft, player))
  switch (effect.type) {
    case 'take-chosen': {
      if (!target || target.hand.length === 0) return NONE
      if (target.hand.length <= effect.count) {
        moveCards(draft, target, player, inIdOrder(target.hand), at)
        return NONE
      }
      const pick: Choice = {
        kind: 'cards',
        seat: player.id,
        pickFrom: { seat: target.id },
        count: effect.count,
      }
      return { choices: [pick] }
    }
    case 'take-random':
      return target ? { choices: blind(player, target, effect.count, false) } : NONE
    case 'collect': {
      const givers = victims().filter((s) => s.hand.length > 0)
      for (const giver of givers) {
        if (giver.hand.length <= effect.each) {
          moveCards(draft, giver, player, inIdOrder(giver.hand), at)
        }
      }
      const choices: Choice[] = givers
        .filter((s) => s.hand.length > 0)
        .map((s) => ({ kind: 'cards', seat: s.id, pickFrom: 'own-hand', count: effect.each }))
      return { choices }
    }
    case 'discard-random': {
      if (!target) return NONE
      const big = effect.bigHand && target.hand.length >= effect.bigHand.atLeast
      const wanted = big ? effect.bigHand!.count : effect.count
      const count = Math.min(wanted, target.hand.length - (effect.floor ?? 0))
      return { choices: blind(player, target, count, true) }
    }
    case 'rough-up':
      if (!target) return NONE
      return { choices: blind(player, target, effect.discard, true), step: { kind: 'steal' } }
    case 'loot':
      if (!target || target.hand.length === 0) return NONE
      return { choices: [{ kind: 'rarity', seat: player.id }], step: { kind: 'pull' } }
    case 'explode':
      return explosion(draft, card, strike, lastRound(draft, card) + 1, at)
    case 'draw-discard': {
      if (effect.dropHand && player.hand.length > 0) {
        discardCards(draft, player, inIdOrder(player.hand), at)
      }
      drawFromDiscard(draft, player, effect.count, at)
      return NONE
    }
    case 'shield': {
      player.shielded = true
      const shield = draft.discard.find((c) => c.id === card.id)
      if (shield) {
        draft.discard = draft.discard.filter((c) => c !== shield)
        player.inFront = [...player.inFront, shield]
      }
      return NONE
    }
    case 'take-skip':
      if (!target) return NONE
      return { choices: blind(player, target, effect.count, false), step: { kind: 'skip' } }
    case 'no-retreat': {
      if (player.noDraw) return NONE
      player.noDraw = true
      player.turnPlays = effect.plays
      draft.turn = { ...draft.turn, bonusPlays: draft.turn.bonusPlays + effect.plays - 1 }
      draft.log.push({ at, type: 'marked', seat: player.id, mark: 'no-retreat' })
      return NONE
    }
    case 'extra-turn':
      player.plannedTurns += 1
      draft.log.push({ at, type: 'marked', seat: player.id, mark: 'extra-turn' })
      return NONE
    case 'all-discard': {
      const hit = new Set([player, ...victims()])
      const discarders = draft.seats.filter((s) => hit.has(s) && s.hand.length > 0)
      for (const seat of discarders) {
        if (seat.hand.length <= effect.each) discardCards(draft, seat, inIdOrder(seat.hand), at)
      }
      const choices: Choice[] = discarders
        .filter((s) => s.hand.length > 0)
        .map((s) => ({
          kind: 'cards',
          seat: s.id,
          pickFrom: 'own-hand',
          count: effect.each,
          discard: true,
        }))
      return { choices, step: { kind: 'draw' } }
    }
    case 'copy-chain':
      if (!target) return NONE
      return {
        choices: blind(player, target, effect.count, effect.move === 'discard'),
        step: { kind: 'chain' },
      }
    case 'swap': {
      if (!target) return NONE
      const mine = inIdOrder(player.hand)
      const theirs = inIdOrder(target.hand)
      if (theirs.length > 0) moveCards(draft, target, player, theirs, at)
      if (mine.length > 0) moveCards(draft, player, target, mine, at)
      return NONE
    }
    case 'combo':
      return {
        choices: target ? blind(player, target, effect.take, false) : [],
        step: { kind: 'combo-discard' },
      }
    case 'cancel':
    case 'reflect':
    case 'double':
      return NONE
  }
}

function follow(
  draft: GameState,
  card: Card,
  strike: Strike,
  step: Step,
  settled: Settled,
  at: number,
): Stage {
  const effect = cardDef(card.kind).effect
  const player = seatById(draft, strike.player)
  const target = hittable(draft, strike.target)
  switch (step.kind) {
    case 'skip':
      if (target && !target.skipNext) {
        target.skipNext = true
        draft.log.push({ at, type: 'marked', seat: target.id, mark: 'skip' })
      }
      return NONE
    case 'steal':
      if (effect.type !== 'rough-up' || !target) return NONE
      if (target.hand.length <= player.hand.length) return NONE
      return { choices: blind(player, target, effect.steal, false) }
    case 'pull':
      if (effect.type !== 'loot' || !target || settled.rarity === undefined) return NONE
      return {
        choices: blind(player, target, effect.count, false),
        step: { kind: 'match', rarity: settled.rarity },
      }
    case 'match': {
      if (!target || target.hand.length === 0) return NONE
      if (!settled.moved.some((c) => cardDef(c.kind).rarity === step.rarity)) return NONE
      return { choices: [{ kind: 'rarity', seat: player.id }], step: { kind: 'pull', again: true } }
    }
    case 'explode': {
      const emptied = settled.from.some((id) => seatById(draft, id).hand.length === 0)
      return emptied ? explosion(draft, card, strike, step.round + 1, at) : NONE
    }
    case 'chain': {
      if (effect.type !== 'copy-chain' || !target || target.hand.length === 0) return NONE
      // A copy must be another card: one just taken is in the hand too.
      const copied = (c: Card) => player.hand.some((h) => h.kind === c.kind && h.id !== c.id)
      if (settled.moved.length === 0 || !settled.moved.every(copied)) return NONE
      return {
        choices: blind(player, target, effect.count, effect.move === 'discard'),
        step: { kind: 'chain' },
      }
    }
    case 'combo-discard': {
      if (effect.type !== 'combo') return NONE
      // A turned card hits only the player it was turned on, so both parts land there.
      const second = strike.turned ? target : hittable(draft, strike.secondTarget)
      return {
        choices: second ? blind(player, second, effect.discard, true) : [],
        step: { kind: 'draw' },
      }
    }
    case 'draw':
      if (effect.type === 'combo' || effect.type === 'all-discard') {
        drawFromDiscard(draft, player, effect.draw, at)
      }
      return NONE
  }
}

// A doubled Corpse Explosion counts its second strike's rounds on from the first's.
function lastRound(draft: GameState, card: Card): number {
  for (let i = draft.log.length - 1; i >= 0; i--) {
    const entry = draft.log[i]
    if (entry.type === 'explosion' && entry.card.id === card.id) return entry.round
    if (entry.type === 'play' && entry.card.id === card.id) return 0
  }
  return 0
}

function explosion(draft: GameState, card: Card, strike: Strike, round: number, at: number): Stage {
  const effect = cardDef(card.kind).effect
  if (effect.type !== 'explode') return NONE
  const player = seatById(draft, strike.player)
  const target = hittable(draft, strike.target)
  const hit = strike.turned ? (target ? [target] : []) : othersIn(draft, player)
  const victims = hit.filter((s) => s.hand.length > 0)
  if (victims.length === 0) return NONE
  draft.log.push({ at, type: 'explosion', seat: player.id, card, round })
  return {
    choices: victims.flatMap((v) => blind(player, v, effect.each, true)),
    step: { kind: 'explode', round },
  }
}

function blind(picker: Seat, from: Seat, count: number, discard: boolean): BlindChoice[] {
  const n = Math.min(count, from.hand.length)
  if (n <= 0) return []
  const choice: BlindChoice = {
    kind: 'blind',
    seat: picker.id,
    from: from.id,
    count: n,
    ...(discard ? { discard: true } : {}),
  }
  // Taking every card leaves nothing to pick; id order keeps how the hand was arranged private.
  if (n < from.hand.length) return [choice]
  return [{ ...choice, picked: inIdOrder(from.hand).map((c) => c.id) }]
}

function finishChoice(draft: GameState, phase: ChoicePhase, at: number): void {
  for (const [i, choice] of phase.choices.entries()) {
    if (choice.picked === undefined) phase.choices[i] = randomPick(draft, choice)
  }
  const { played, strike, repeats, choices, step } = phase
  proceed(draft, played, strike, repeats, { choices, ...(step ? { step } : {}) }, at)
}

function randomPick(draft: GameState, choice: Choice): Choice {
  if (choice.kind === 'rarity') {
    let index: number
    ;[index, draft.rng] = nextInt(draft.rng, RARITIES.length)
    return { ...choice, picked: RARITIES[index] }
  }
  let cards: Card[]
  ;[cards, draft.rng] = pickSome(sourceOf(draft, choice).hand, choice.count, draft.rng)
  return { ...choice, picked: cards.map((c) => c.id) }
}

function settle(draft: GameState, strike: Strike, choices: Choice[], at: number): Settled {
  const player = seatById(draft, strike.player)
  const settled: Settled = { moved: [], from: [] }
  for (const choice of choices) {
    if (choice.kind === 'rarity') {
      settled.rarity = choice.picked
      continue
    }
    const from = sourceOf(draft, choice)
    const picked = (choice.picked ?? []).map((id) => from.hand.find((c) => c.id === id)!)
    if (choice.kind === 'blind') {
      settled.moved.push(...picked)
      settled.from.push(from.id)
    }
    if (choice.discard) discardCards(draft, from, picked, at)
    else moveCards(draft, from, player, picked, at)
  }
  return settled
}

function drawFromDiscard(draft: GameState, player: Seat, count: number, at: number): void {
  if (player.noDraw) return
  let drawn: Card[]
  ;[drawn, draft.rng] = pickSome(draft.discard, count, draft.rng)
  const gone = new Set(drawn.map((c) => c.id))
  draft.discard = draft.discard.filter((c) => !gone.has(c.id))
  player.hand = [...player.hand, ...drawn]
  draft.log.push({ at, type: 'drew', seat: player.id, count: drawn.length, cards: drawn })
}

// Only a turned card can be aimed at a shielded seat, and the shield still holds.
function hittable(draft: GameState, id: string | undefined): Seat | undefined {
  const seat = id === undefined ? undefined : seatById(draft, id)
  return seat && !seat.shielded && !seat.out ? seat : undefined
}

function sourceOf(state: GameState, choice: CardChoice | BlindChoice): Seat {
  if (choice.kind === 'blind') return seatById(state, choice.from)
  return seatById(state, choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat)
}

function othersIn(draft: GameState, player: Seat): Seat[] {
  return draft.seats.filter((s) => s !== player && !s.out && !s.shielded)
}

function moveCards(draft: GameState, from: Seat, to: Seat, cards: Card[], at: number): void {
  const ids = new Set(cards.map((c) => c.id))
  from.hand = from.hand.filter((c) => !ids.has(c.id))
  to.hand = [...to.hand, ...cards]
  draft.log.push({
    at,
    type: 'took',
    seat: to.id,
    from: from.id,
    count: cards.length,
    cards: cards.slice(),
  })
}

function discardCards(draft: GameState, seat: Seat, cards: Card[], at: number): void {
  const ids = new Set(cards.map((c) => c.id))
  seat.hand = seat.hand.filter((c) => !ids.has(c.id))
  draft.discard = [...draft.discard, ...cards]
  draft.log.push({ at, type: 'burned', seat: seat.id, cards: cards.slice() })
}

function continueTurn(draft: GameState, openedAt: number): void {
  const current = draft.seats[draft.turn.seat]
  if (current.hand.length > 0 && draft.turn.bonusPlays > 0) {
    draft.turn = { ...draft.turn, bonusPlays: draft.turn.bonusPlays - 1 }
    draft.phase = { ...playPhase(draft, current, openedAt, true), optional: true }
    return
  }
  endOfTurn(draft, openedAt)
}

function passTurn(draft: GameState, at: number, auto: boolean): void {
  const seat = draft.seats[draft.turn.seat].id
  draft.log.push({ at, type: 'pass', seat, ...(auto ? { auto } : {}) })
  endOfTurn(draft, at)
}

function endOfTurn(draft: GameState, openedAt: number): void {
  draft.seats[draft.turn.seat].firstTurnOver = true
  const emptied = draft.seats.filter((s) => !s.out && s.hand.length === 0)
  if (emptied.length > 0) {
    for (const seat of emptied) {
      seat.out = true
      dropShield(draft, seat)
    }
    const ids = emptied.map((s) => s.id)
    draft.finishOrder.push(ids)
    draft.log.push({ at: openedAt, type: 'out', seats: ids })
  }

  const left = draft.seats.filter((s) => !s.out)
  if (left.length <= 1) {
    const tie = left.length === 0
    const winners = tie ? draft.finishOrder[draft.finishOrder.length - 1] : [left[0].id]
    for (const seat of left) dropShield(draft, seat)
    draft.phase = { kind: 'over', winners, tie }
    draft.log.push({ at: openedAt, type: 'over', winners, tie })
    return
  }

  // Each pass uses an extra turn, uses a skip or moves one seat on, so it ends.
  let next = draft.turn.seat
  for (;;) {
    const current = draft.seats[next]
    const extra = !current.out && current.extraTurns > 0
    if (extra) current.extraTurns -= 1
    else {
      do next = (next + 1) % draft.seats.length
      while (draft.seats[next].out)
    }
    const seat = draft.seats[next]
    if (!seat.skipNext) {
      startTurn(draft, next, openedAt, extra)
      return
    }
    seat.skipNext = false
    // A skip costs one turn: turns planned for this rotation still follow it.
    if (!extra) planTurns(seat)
    dropShield(draft, seat)
    draft.log.push({ at: openedAt, type: 'skipped', seat: seat.id })
  }
}

function startTurn(draft: GameState, index: number, openedAt: number, extra = false): void {
  const seat = draft.seats[index]
  dropShield(draft, seat)
  if (!extra) planTurns(seat)
  draft.turn = { seat: index, bonusPlays: seat.turnPlays - 1 }
  const drawn: Card | undefined = seat.noDraw ? undefined : draft.drawPile[0]
  if (drawn) {
    draft.drawPile = draft.drawPile.slice(1)
    seat.hand = [...seat.hand, drawn]
  }
  draft.log.push({
    at: openedAt,
    type: 'turn',
    seat: seat.id,
    drew: drawn !== undefined,
    ...(extra ? { extra } : {}),
  })
  draft.phase = playPhase(draft, seat, openedAt)
}

function planTurns(seat: Seat): void {
  seat.extraTurns += seat.plannedTurns
  seat.plannedTurns = 0
}

function dropShield(draft: GameState, seat: Seat): void {
  seat.shielded = false
  if (seat.inFront.length === 0) return
  draft.discard = [...draft.discard, ...seat.inFront]
  seat.inFront = []
}

function toPlayed(
  seat: string,
  card: Card,
  target: string | undefined,
  secondTarget?: string,
): Played {
  return {
    seat,
    card,
    ...(target === undefined ? {} : { target }),
    ...(secondTarget === undefined ? {} : { secondTarget }),
  }
}

function playPhase(draft: GameState, seat: Seat, openedAt: number, optional = false) {
  const length = playLength(draft, seat, optional)
  const deadline = openedAt + length
  return { kind: 'play' as const, deadline, ...kittyAt(draft, [seat], openedAt, length) }
}

// The owner gave the first turn's longer time to its first play only.
function playLength(state: GameState, seat: Seat, optional = false): number {
  if (seat.away) return state.config.botDelayMs
  return seat.firstTurnOver || optional ? state.config.turnMs : state.config.firstTurnMs
}

function seatById(state: GameState, id: string): Seat {
  const seat = state.seats.find((s) => s.id === id)
  if (!seat) throw new Error(`Unknown seat: ${id}`)
  return seat
}

// Cards and log entries are shared with the input, so they must be replaced, never edited.
function draftOf(state: GameState): GameState {
  return {
    ...state,
    seats: state.seats.map((s) => ({ ...s, hand: s.hand.slice(), inFront: s.inFront.slice() })),
    drawPile: state.drawPile.slice(),
    discard: state.discard.slice(),
    turn: { ...state.turn },
    log: state.log.slice(),
    finishOrder: state.finishOrder.map((group) => group.slice()),
    phase: structuredClone(state.phase),
  }
}
