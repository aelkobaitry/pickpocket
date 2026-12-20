import { effectTypeOf, targetingOf } from './cards.js'
import type { Card } from './deck.js'
import type { Seat } from './types.js'

export interface WindowCard {
  seat: string
  card: Card
  target?: string
  secondTarget?: string
}

export interface WindowOutcome {
  stands: boolean
  player: string
  target?: string
  secondTarget?: string
  turned: boolean
}

// Runs on the server's state and on a browser's view, so unknown kinds count as neither answer.
export function windowOutcome(played: WindowCard, answers: readonly WindowCard[]): WindowOutcome {
  const standing = answers.map(() => true)
  let playedStands = true
  for (let i = answers.length - 1; i >= 0; i--) {
    const cancels = standing[i] && effectTypeOf(answers[i].card.kind) === 'cancel'
    if (i === 0) playedStands = !cancels
    else standing[i - 1] = !cancels
  }
  const second = played.secondTarget === undefined ? {} : { secondTarget: played.secondTarget }
  if (!playedStands) {
    return { stands: false, player: played.seat, target: played.target, ...second, turned: false }
  }
  let player = played.seat
  let target = played.target
  let turned = false
  for (const [i, answer] of answers.entries()) {
    if (!standing[i] || effectTypeOf(answer.card.kind) !== 'reflect') continue
    target = player
    player = answer.seat
    turned = true
  }
  return turned
    ? { stands: true, player, target, turned }
    : { stands: true, player, target, ...second, turned }
}

export function hitSeatsAmong(
  seats: readonly Pick<Seat, 'id' | 'out' | 'shielded'>[],
  played: WindowCard,
  answers: readonly WindowCard[],
): string[] {
  const outcome = windowOutcome(played, answers)
  if (!outcome.stands) return []
  const open = (id: string | undefined) => seats.find((s) => s.id === id && !s.out && !s.shielded)
  if (outcome.turned) return open(outcome.target) ? [outcome.target!] : []
  const targeting = targetingOf(played.card.kind)
  if (targeting === 'player') {
    const aimed = new Set([outcome.target, outcome.secondTarget])
    return [...aimed].filter((id): id is string => open(id) !== undefined)
  }
  if (targeting === 'everyone-else') {
    return seats.filter((s) => s.id !== outcome.player && !s.out && !s.shielded).map((s) => s.id)
  }
  return []
}

export function canCounterAmong(
  seats: readonly Pick<Seat, 'id' | 'out' | 'shielded'>[],
  played: WindowCard,
  answers: readonly WindowCard[],
  seatId: string,
): boolean {
  return hitSeatsAmong(seats, played, answers).includes(seatId)
}
