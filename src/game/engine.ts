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
import { nextInt, pickSome, seedFrom, shuffle } from './rng.js'
import type {
  Action,
  ActionResult,
  AlibiAction,
  ArrangeAction,
  CardChoice,
  Choice,
  ChooseAction,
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
  Strike,
} from './types.js'
import { DEFAULT_GAME_CONFIG, RULES } from './types.js'
import { canCounterAmong, windowOutcome } from './window.js'

export function newGame(
  seatIds: readonly string[],
  seed: readonly number[],
  now: number,
  deck: DeckList,
  config: Partial<GameConfig> = {},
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
    })),
    drawPile: deal.drawPile,
    discard: [],
    turn: { seat: first, bonusPlays: 0 },
    phase: { kind: 'play', deadline: now },
    rng,
    log: [],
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
    if (phase.kind === 'play' && phase.optional) {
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

function isDue(phase: Phase, now: number): phase is Exclude<Phase, { kind: 'over' }> {
  return phase.kind !== 'over' && phase.deadline <= now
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
  const phase = draft.phase as WindowPhase
  const mover = seatById(draft, seatId)
  mover.hand = mover.hand.filter((c) => c.id !== card.id)
  draft.discard.push(card)
  phase.alibis.push({ seat: seatId, card })
  phase.deadline = now + draft.config.windowMs
  draft.log.push({ at: now, type, seat: seatId, card })
  return { ok: true, state: draft }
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
  const open = openChoice(state, action.seat, 'cards')
  if ('ok' in open) return open
  const choice = (state.phase as ChoicePhase).choices[open.index] as CardChoice
  const cardIds = action.cardIds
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

function autoPlay(draft: GameState, openedAt: number): void {
  const seat = draft.seats[draft.turn.seat]
  let index: number
  ;[index, draft.rng] = nextInt(draft.rng, seat.hand.length)
  const card = seat.hand[index]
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
  playCard(draft, toPlayed(seat.id, card, target, second), openedAt, true)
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
  draft.phase = { kind: 'window', played, alibis: [], deadline: openedAt + draft.config.windowMs }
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
  const choices = resolveEffect(draft, played.card, strike, openedAt)
  if (choices.length === 0) {
    nextStrike(draft, played, strike, repeats, openedAt)
    return
  }
  const allAway = choices.every((c) => seatById(draft, c.seat).away)
  const own = choices.some((c) => c.kind === 'cards' && c.pickFrom === 'own-hand')
  const { botDelayMs, ownChoiceMs, choiceMs } = draft.config
  const length = allAway ? botDelayMs : own ? ownChoiceMs : choiceMs
  draft.phase = { kind: 'choice', played, strike, repeats, choices, deadline: openedAt + length }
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

function resolveEffect(draft: GameState, card: Card, strike: Strike, at: number): Choice[] {
  const effect = cardDef(card.kind).effect
  const player = seatById(draft, strike.player)
  const target = hittable(draft, strike.target)
  const victims = () => (strike.turned ? (target ? [target] : []) : othersIn(draft, player))
  switch (effect.type) {
    case 'take-chosen': {
      if (!target || target.hand.length === 0) return []
      if (target.hand.length <= effect.count) {
        moveCards(draft, target, player, inIdOrder(target.hand), at)
        return []
      }
      return [
        { kind: 'cards', seat: player.id, pickFrom: { seat: target.id }, count: effect.count },
      ]
    }
    case 'take-random': {
      if (target) takeRandom(draft, target, player, effect.count, at)
      return []
    }
    case 'collect': {
      const givers = victims().filter((s) => s.hand.length > 0)
      for (const giver of givers) {
        if (giver.hand.length <= effect.each) {
          moveCards(draft, giver, player, inIdOrder(giver.hand), at)
        }
      }
      return givers
        .filter((s) => s.hand.length > 0)
        .map((s) => ({ kind: 'cards', seat: s.id, pickFrom: 'own-hand', count: effect.each }))
    }
    case 'discard-random': {
      if (target) {
        const big = effect.bigHand && target.hand.length >= effect.bigHand.atLeast
        const wanted = big ? effect.bigHand!.count : effect.count
        const count = Math.min(wanted, target.hand.length - (effect.floor ?? 0))
        discardRandom(draft, target, count, at)
      }
      return []
    }
    case 'rough-up': {
      if (!target) return []
      discardRandom(draft, target, effect.discard, at)
      if (target.hand.length > player.hand.length) {
        takeRandom(draft, target, player, effect.steal, at)
      }
      return []
    }
    case 'loot':
      if (!target || target.hand.length === 0) return []
      return [{ kind: 'rarity', seat: player.id }]
    case 'explode': {
      const hits = victims()
      // Every repeat needs a seat newly at 0, so there is at most one round per seat.
      for (let round = 0; round <= hits.length; round++) {
        const hit = hits.filter((s) => s.hand.length > 0)
        for (const victim of hit) discardRandom(draft, victim, effect.each, at)
        if (!hit.some((s) => s.hand.length === 0)) break
      }
      return []
    }
    case 'draw-discard': {
      if (effect.dropHand && player.hand.length > 0) {
        discardCards(draft, player, inIdOrder(player.hand), at)
      }
      drawFromDiscard(draft, player, effect.count, at)
      return []
    }
    case 'shield': {
      player.shielded = true
      const shield = draft.discard.find((c) => c.id === card.id)
      if (shield) {
        draft.discard = draft.discard.filter((c) => c !== shield)
        player.inFront = [...player.inFront, shield]
      }
      return []
    }
    case 'take-skip': {
      if (!target) return []
      takeRandom(draft, target, player, effect.count, at)
      if (!target.skipNext) {
        target.skipNext = true
        draft.log.push({ at, type: 'marked', seat: target.id, mark: 'skip' })
      }
      return []
    }
    case 'no-retreat': {
      if (player.noDraw) return []
      player.noDraw = true
      player.turnPlays = effect.plays
      draft.turn = { ...draft.turn, bonusPlays: draft.turn.bonusPlays + effect.plays - 1 }
      draft.log.push({ at, type: 'marked', seat: player.id, mark: 'no-retreat' })
      return []
    }
    case 'extra-turn':
      player.plannedTurns += 1
      draft.log.push({ at, type: 'marked', seat: player.id, mark: 'extra-turn' })
      return []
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
      if (choices.length === 0) drawFromDiscard(draft, player, effect.draw, at)
      return choices
    }
    case 'copy-chain':
      if (target) copyChain(draft, player, target, effect.move, effect.count, at)
      return []
    case 'swap': {
      if (!target) return []
      const mine = inIdOrder(player.hand)
      const theirs = inIdOrder(target.hand)
      if (theirs.length > 0) moveCards(draft, target, player, theirs, at)
      if (mine.length > 0) moveCards(draft, player, target, mine, at)
      return []
    }
    case 'combo': {
      // A turned card hits only the player it was turned on, so both parts land there.
      const second = strike.turned ? target : hittable(draft, strike.secondTarget)
      if (target) takeRandom(draft, target, player, effect.take, at)
      if (second) discardRandom(draft, second, effect.discard, at)
      drawFromDiscard(draft, player, effect.draw, at)
      return []
    }
    case 'cancel':
    case 'reflect':
    case 'double':
      return []
  }
}

function finishChoice(draft: GameState, phase: ChoicePhase, at: number): void {
  for (const [i, choice] of phase.choices.entries()) {
    if (choice.picked !== undefined) continue
    if (choice.kind === 'rarity') {
      let index: number
      ;[index, draft.rng] = nextInt(draft.rng, RARITIES.length)
      phase.choices[i] = { ...choice, picked: RARITIES[index] }
    } else {
      let cards: Card[]
      ;[cards, draft.rng] = pickSome(sourceOf(draft, choice).hand, choice.count, draft.rng)
      phase.choices[i] = { ...choice, picked: cards.map((c) => c.id) }
    }
  }

  const { played, strike } = phase
  const player = seatById(draft, strike.player)
  for (const choice of phase.choices) {
    if (choice.kind === 'rarity') {
      const effect = cardDef(played.card.kind).effect
      const count = effect.type === 'loot' ? effect.count : 1
      loot(draft, player, seatById(draft, strike.target!), choice.picked!, count, at)
      continue
    }
    const from = sourceOf(draft, choice)
    const picked = (choice.picked ?? []).map((id) => from.hand.find((c) => c.id === id)!)
    if (choice.discard) discardCards(draft, from, picked, at)
    else moveCards(draft, from, player, picked, at)
  }
  const effect = cardDef(played.card.kind).effect
  if (effect.type === 'all-discard') drawFromDiscard(draft, player, effect.draw, at)
  nextStrike(draft, played, strike, phase.repeats, at)
}

function loot(
  draft: GameState,
  player: Seat,
  target: Seat,
  rarity: Rarity,
  count: number,
  at: number,
): void {
  const taken: Card[] = []
  while (target.hand.length > 0) {
    let cards: Card[]
    ;[cards, draft.rng] = pickSome(target.hand, count, draft.rng)
    const ids = new Set(cards.map((c) => c.id))
    target.hand = target.hand.filter((c) => !ids.has(c.id))
    taken.push(...cards)
    if (!cards.some((c) => cardDef(c.kind).rarity === rarity)) break
  }
  player.hand = [...player.hand, ...taken]
  draft.log.push({
    at,
    type: 'took',
    seat: player.id,
    from: target.id,
    count: taken.length,
    cards: taken,
  })
}

// A copy must be another card: the one just taken is in the hand too.
function copyChain(
  draft: GameState,
  player: Seat,
  target: Seat,
  move: 'take' | 'discard',
  count: number,
  at: number,
): void {
  const moved: Card[] = []
  const copied = (card: Card) => player.hand.some((c) => c.kind === card.kind && c.id !== card.id)
  while (target.hand.length > 0) {
    let cards: Card[]
    ;[cards, draft.rng] = pickSome(target.hand, count, draft.rng)
    const ids = new Set(cards.map((c) => c.id))
    target.hand = target.hand.filter((c) => !ids.has(c.id))
    if (move === 'take') player.hand = [...player.hand, ...cards]
    else draft.discard = [...draft.discard, ...cards]
    moved.push(...cards)
    if (!cards.every(copied)) break
  }
  if (moved.length === 0) return
  if (move === 'discard') {
    draft.log.push({ at, type: 'burned', seat: target.id, cards: moved })
    return
  }
  draft.log.push({
    at,
    type: 'took',
    seat: player.id,
    from: target.id,
    count: moved.length,
    cards: moved,
  })
}

function drawFromDiscard(draft: GameState, player: Seat, count: number, at: number): void {
  if (player.noDraw) return
  let mixed: Card[]
  ;[mixed, draft.rng] = shuffle(draft.discard, draft.rng)
  const drawn = mixed.slice(0, count)
  draft.discard = mixed.slice(drawn.length)
  player.hand = [...player.hand, ...drawn]
  draft.log.push({ at, type: 'drew', seat: player.id, count: drawn.length, cards: drawn })
}

// Only a turned card can be aimed at a shielded seat, and the shield still holds.
function hittable(draft: GameState, id: string | undefined): Seat | undefined {
  const seat = id === undefined ? undefined : seatById(draft, id)
  return seat && !seat.shielded && !seat.out ? seat : undefined
}

function sourceOf(state: GameState, choice: CardChoice): Seat {
  return seatById(state, choice.pickFrom === 'own-hand' ? choice.seat : choice.pickFrom.seat)
}

function othersIn(draft: GameState, player: Seat): Seat[] {
  return draft.seats.filter((s) => s !== player && !s.out && !s.shielded)
}

function takeRandom(draft: GameState, from: Seat, to: Seat, count: number, at: number): void {
  if (from.hand.length === 0 || count <= 0) return
  let taken: Card[]
  ;[taken, draft.rng] = pickSome(from.hand, count, draft.rng)
  moveCards(draft, from, to, taken, at)
}

function discardRandom(draft: GameState, seat: Seat, count: number, at: number): void {
  if (seat.hand.length === 0 || count <= 0) return
  let cards: Card[]
  ;[cards, draft.rng] = pickSome(seat.hand, count, draft.rng)
  discardCards(draft, seat, cards, at)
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
    const deadline = openedAt + playLength(draft, current, true)
    draft.phase = { kind: 'play', deadline, optional: true }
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
  draft.phase = { kind: 'play', deadline: openedAt + playLength(draft, seat) }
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
