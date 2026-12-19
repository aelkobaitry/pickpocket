import { describe, expect, it } from 'vitest'
import { newGame } from '../src/game/index.js'
import type { GameState } from '../src/game/index.js'
import { ApiError } from './errors.js'
import {
  addPerson,
  applyPresence,
  draftOf,
  hasChanges,
  hostId,
  promotionOrder,
  removePerson,
  roomView,
  settle,
  startGame,
  takeAction,
} from './room.js'
import type { Person, Room, Status } from './room.js'

const SEED = [1, 2, 3, 4]
const NOW = 1_000_000

let nextOrder = 1
function person(id: string, status: Status, extra: Partial<Person> = {}): Person {
  return {
    id,
    nickname: id.toUpperCase(),
    status,
    seatOrder: status === 'seated' ? nextOrder++ : null,
    tokenHash: status === 'left' ? null : new Uint8Array(32),
    away: false,
    stale: false,
    ...extra,
  }
}

function room(game: GameState | null = null): Room {
  return {
    version: 7,
    game,
    seatNames: game ? Object.fromEntries(game.seats.map((s) => [s.id, s.id])) : null,
    gameNumber: game ? 1 : 0,
  }
}

function seated(n: number, prefix = 's'): Person[] {
  return Array.from({ length: n }, (_, i) => person(`${prefix}${i}`, 'seated'))
}

function errorOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    if (error instanceof ApiError) return `${error.status} ${error.code}`
    throw error
  }
  return undefined
}

describe('hostId', () => {
  it('is the lowest seat order among seated people', () => {
    const people = [person('w', 'waiting'), ...seated(3)]
    people.reverse()
    expect(hostId(people)).toBe('s0')
  })

  it('skips stale seats, unless every seat is stale', () => {
    const people = seated(3)
    people[0].away = true
    expect(hostId(people)).toBe('s1')
    for (const p of people) p.away = true
    expect(hostId(people)).toBe('s0')
  })

  it('never counts the caller as stale', () => {
    const people = seated(3)
    people[0].away = true
    const d = draftOf(room(), people, 's0')
    expect(hostId(d.people)).toBe('s0')
  })

  it('is null in an empty room', () => {
    expect(hostId([person('w', 'watching')])).toBeNull()
  })
})

describe('promotion', () => {
  it('takes waiting and watching together in join order', () => {
    const people = [
      person('a', 'watching'),
      person('s', 'seated'),
      person('b', 'waiting'),
      person('c', 'watching'),
    ]
    expect(promotionOrder(people).map((p) => p.id)).toEqual(['a', 'b', 'c'])
  })

  it('fills seats up to 8 with no game running, in that order', () => {
    const people = [
      ...seated(6),
      person('a', 'watching'),
      person('b', 'waiting'),
      person('c', 'watching'),
    ]
    const d = draftOf(room(), people, null)
    settle(d)
    expect(d.promotions).toEqual(['a', 'b'])
    expect(d.people.find((p) => p.id === 'c')!.status).toBe('watching')
    const orders = ['s5', 'a', 'b'].map((id) => d.people.find((p) => p.id === id)!.seatOrder!)
    expect(orders[0]).toBeLessThan(orders[1])
    expect(orders[1]).toBeLessThan(orders[2])
  })

  it('does not promote while a game runs', () => {
    const people = [...seated(3), person('w', 'waiting')]
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const d = draftOf(room(game), people, null)
    settle(d)
    expect(d.promotions).toEqual([])
  })
})

describe('applyPresence', () => {
  it('deletes stale waiting and watching people, and stale seats only with no game', () => {
    const people = [
      ...seated(3),
      person('w', 'waiting', { stale: true }),
      person('x', 'watching', { stale: true }),
    ]
    people[1].stale = true
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)

    const running = draftOf(room(game), people, null)
    applyPresence(running, NOW)
    expect(running.deletes).toEqual(['w', 'x'])

    const idle = draftOf(room(), people, null)
    applyPresence(idle, NOW)
    expect(idle.deletes.sort()).toEqual(['s1', 'w', 'x'])
  })

  it('never deletes the caller for staleness', () => {
    const people = [...seated(8), person('w', 'watching', { stale: true, away: true })]
    const d = draftOf(room(), people, 'w')
    applyPresence(d, NOW)
    expect(hasChanges(d)).toBe(false)
  })

  it('marks seats away when their person left or is gone, not when stale, and the caller back', () => {
    const people = [...seated(3), person('quit', 'left')]
    people[1].away = true
    let game = newGame(['s0', 's1', 's2', 'quit', 'gone'], SEED, NOW)
    game = { ...game, seats: game.seats.map((s) => (s.id === 's0' ? { ...s, away: true } : s)) }
    const d = draftOf(room(game), people, 's0')
    applyPresence(d, NOW)
    const away = Object.fromEntries(d.room.game!.seats.map((s) => [s.id, s.away]))
    expect(away).toEqual({ s0: false, s1: false, s2: false, quit: true, gone: true })
    expect(d.roomChanged).toBe(true)
  })

  it('keeps a seat an older server marked away for staleness until its own player comes back', () => {
    const people = seated(3).map((p) => (p.id === 's1' ? { ...p, away: true } : p))
    let game = newGame(['s0', 's1', 's2'], SEED, NOW)
    game = { ...game, seats: game.seats.map((s) => (s.id === 's1' ? { ...s, away: true } : s)) }
    const other = draftOf(room(game), people, 's0')
    applyPresence(other, NOW)
    expect(other.room.game!.seats.find((s) => s.id === 's1')!.away).toBe(true)

    const own = draftOf(room(game), people, 's1')
    applyPresence(own, NOW)
    expect(own.room.game!.seats.find((s) => s.id === 's1')!.away).toBe(false)
  })

  it('leaves a stale player on turn the full turn, then plays at random at its deadline', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const turn = game.seats[game.turn.seat].id
    const people = seated(3).map((p) => (p.id === turn ? { ...p, away: true } : p))
    const caller = people.find((p) => p.id !== turn)!.id
    const deadline = NOW + game.config.turnMs
    expect(game.phase).toEqual({ kind: 'play', deadline })

    const early = draftOf(room(game), people, caller)
    applyPresence(early, NOW + game.config.botDelayMs)
    expect(hasChanges(early)).toBe(false)
    applyPresence(early, deadline - 1)
    expect(hasChanges(early)).toBe(false)

    const due = draftOf(room(game), people, caller)
    applyPresence(due, deadline)
    expect(due.room.game!.phase).toMatchObject({ kind: 'window', played: { seat: turn } })
    expect(due.room.game!.log.at(-1)).toMatchObject({ type: 'play', seat: turn, auto: true })
    expect(due.room.game!.seats.find((s) => s.id === turn)!.away).toBe(true)
  })

  it("clears a missed turn's away mark only on that player's own request", () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const turn = game.seats[game.turn.seat].id
    const caller = game.seats.find((s) => s.id !== turn)!.id
    const deadline = NOW + game.config.turnMs
    const timedOut = draftOf(room(game), seated(3), caller)
    applyPresence(timedOut, deadline)
    const missed = timedOut.room.game!
    expect(missed.seats.find((s) => s.id === turn)!.away).toBe(true)

    const other = draftOf(room(missed), seated(3), caller)
    applyPresence(other, deadline + 1)
    expect(hasChanges(other)).toBe(false)
    expect(roomView(other, 8, deadline + 1).room.people.find((p) => p.id === turn)).toMatchObject({
      status: 'seated',
      away: true,
    })

    const hidden = draftOf(room(missed), seated(3), turn, true)
    applyPresence(hidden, deadline + 1)
    expect(hasChanges(hidden)).toBe(false)
    expect(roomView(hidden, 8, deadline + 1).room.people.find((p) => p.id === turn)).toMatchObject({
      away: true,
    })

    const own = draftOf(room(missed), seated(3), turn)
    applyPresence(own, deadline + 1)
    expect(own.room.game!.seats.find((s) => s.id === turn)!.away).toBe(false)
    expect(own.room.game!.phase).toEqual(missed.phase)
  })

  it('gives stale choosers the full choice time', () => {
    const base = newGame(['s0', 's1', 's2'], SEED, NOW)
    const shakedown = { id: 'k', kind: 'shakedown' }
    const game: GameState = {
      ...base,
      turn: { seat: 2, playsLeft: 1 },
      phase: { kind: 'window', played: { seat: 's2', card: shakedown }, alibis: [], deadline: NOW },
    }
    const people = seated(3).map((p) => (p.id === 's2' ? p : { ...p, away: true }))
    const d = draftOf(room(game), people, 's2')
    applyPresence(d, NOW)
    const phase = d.room.game!.phase
    expect(phase).toMatchObject({ kind: 'choice', deadline: NOW + game.config.choiceMs })
    if (phase.kind !== 'choice') return
    expect(phase.choices.map((c) => [c.seat, !!c.picked])).toEqual([
      ['s0', false],
      ['s1', false],
    ])

    const later = draftOf(room(d.room.game!), people, 's2')
    applyPresence(later, NOW + game.config.choiceMs - 1)
    expect(hasChanges(later)).toBe(false)
    const back = draftOf(room(d.room.game!), people, 's0')
    applyPresence(back, NOW + 1)
    const mine = back.room.game!.seats.find((s) => s.id === 's0')!.hand[0].id
    expect(takeAction(back, { type: 'choose', cardIds: [mine] }, NOW + 1)).toBeNull()
    expect(back.room.game!.phase.kind).toBe('choice')
  })

  it('marks the caller back before marking a seat earlier in order away', () => {
    const base = newGame(['s0', 's1', 's2'], SEED, NOW)
    const shakedown = { id: 'k', kind: 'shakedown' }
    const game: GameState = {
      ...base,
      seats: base.seats.map((s) => (s.id === 's1' ? { ...s, away: true } : s)),
      turn: { seat: 2, playsLeft: 1 },
      phase: {
        kind: 'choice',
        played: { seat: 's2', card: shakedown },
        choices: [
          { seat: 's0', pickFrom: 'own-hand', count: 1 },
          { seat: 's1', pickFrom: 'own-hand', count: 1 },
        ],
        deadline: NOW + 10_000,
      },
    }
    const people = seated(3).filter((p) => p.id !== 's0')
    const d = draftOf(room(game), people, 's1')
    applyPresence(d, NOW)
    expect(d.room.game!.seats.find((s) => s.id === 's0')!.away).toBe(true)
    const phase = d.room.game!.phase
    expect(phase.kind).toBe('choice')
    if (phase.kind !== 'choice') return
    expect(phase.choices.map((c) => [c.seat, !!c.picked])).toEqual([
      ['s0', false],
      ['s1', false],
    ])
    const mine = d.room.game!.seats.find((s) => s.id === 's1')!.hand[0].id
    expect(takeAction(d, { type: 'choose', cardIds: [mine] }, NOW)).toBeNull()
  })

  it('changes nothing when everyone is fresh', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const d = draftOf(room(game), seated(3), 's1')
    applyPresence(d, NOW)
    expect(hasChanges(d)).toBe(false)
  })
})

describe('addPerson', () => {
  const joiner = { id: 'new', nickname: 'New', tokenHash: new Uint8Array(32) }

  it('seats with no game until 8 are seated, then watches', () => {
    const d = draftOf(room(), seated(7), null)
    expect(addPerson(d, joiner)).toBe('seated')
    const full = draftOf(room(), seated(8), null)
    expect(addPerson(full, joiner)).toBe('watching')
  })

  it('waits mid-game while seated + waiting < 8, then watches', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const people = [
      ...seated(3),
      ...Array.from({ length: 4 }, (_, i) => person(`w${i}`, 'waiting')),
    ]
    expect(addPerson(draftOf(room(game), people, null), joiner)).toBe('waiting')
    people.push(person('w4', 'waiting'))
    expect(addPerson(draftOf(room(game), people, null), joiner)).toBe('watching')
  })

  it('refuses a 51st person', () => {
    const people = [
      ...seated(8),
      ...Array.from({ length: 42 }, (_, i) => person(`x${i}`, 'watching')),
    ]
    expect(errorOf(() => addPerson(draftOf(room(), people, null), joiner))).toBe('409 room-full')
  })
})

describe('removePerson', () => {
  it('deletes the row and promotes with no game running', () => {
    const people = [...seated(8), person('x', 'watching')]
    const d = draftOf(room(), people, 's3')
    removePerson(d, NOW)
    settle(d)
    expect(d.deletes).toEqual(['s3'])
    expect(d.promotions).toEqual(['x'])
  })

  it('leaves a seat in a running game to a bot', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const d = draftOf(room(game), seated(3), 's1')
    removePerson(d, NOW)
    settle(d)
    expect(d.departures).toEqual(['s1'])
    expect(d.deletes).toEqual([])
    const me = d.people.find((p) => p.id === 's1')!
    expect(me).toMatchObject({ status: 'left', tokenHash: null, seatOrder: null })
    expect(d.room.game!.seats.find((s) => s.id === 's1')!.away).toBe(true)
  })

  it('deletes someone waiting mid-game', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const d = draftOf(room(game), [...seated(3), person('w', 'waiting')], 'w')
    removePerson(d, NOW)
    expect(d.deletes).toEqual(['w'])
    expect(d.roomChanged).toBe(false)
  })
})

describe('clearing a finished game', () => {
  function over(): GameState {
    return {
      ...newGame(['s0', 's1', 's2'], SEED, NOW),
      phase: { kind: 'over', winners: ['s0'], tie: false },
    }
  }

  it('clears the game and seat names when the last player leaves, keeping the game number', () => {
    const d = draftOf({ ...room(over()), gameNumber: 4 }, [person('s2', 'seated')], 's2')
    removePerson(d, NOW)
    settle(d)
    expect(d.deletes).toEqual(['s2'])
    expect(d.room).toMatchObject({ game: null, seatNames: null, gameNumber: 4 })
    expect(d.roomChanged).toBe(true)
  })

  it('keeps the game while one of its players is still in the room', () => {
    const d = draftOf(room(over()), [person('s0', 'seated'), person('s1', 'seated')], 's1')
    removePerson(d, NOW)
    settle(d)
    expect(d.room.game!.phase.kind).toBe('over')
    expect(d.room.seatNames).not.toBeNull()
  })

  it('clears it with only people who were not in the game left, and seats them', () => {
    const people = [person('s0', 'seated'), person('w', 'waiting'), person('x', 'watching')]
    const d = draftOf(room(over()), people, 's0')
    removePerson(d, NOW)
    settle(d)
    expect(d.room.game).toBeNull()
    expect(d.promotions).toEqual(['w', 'x'])
  })

  it('clears it on a read that deletes the last stale player', () => {
    const people = [person('s0', 'seated', { stale: true }), person('s1', 'left')]
    const d = draftOf(room(over()), people, null)
    applyPresence(d, NOW)
    expect(d.deletes.sort()).toEqual(['s0', 's1'])
    expect(d.room.game).toBeNull()
    expect(hasChanges(d)).toBe(true)
  })

  it('keeps a running game nobody is at, and changes nothing with no game', () => {
    const running = draftOf(room(newGame(['s0', 's1', 's2'], SEED, NOW)), [], null)
    settle(running)
    expect(running.room.game).not.toBeNull()
    const empty = draftOf(room(), [], null)
    applyPresence(empty, NOW)
    expect(hasChanges(empty)).toBe(false)
  })
})

describe('takeAction', () => {
  it('refuses anyone without a seat in the game', () => {
    const people = [...seated(3), person('w', 'waiting')]
    expect(takeAction(draftOf(room(), people, 's0'), { type: 'alibi', cardId: 'c' }, NOW)).toEqual(
      new ApiError(403, 'not-playing'),
    )
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const refused = takeAction(
      draftOf(room(game), people, 'w'),
      { type: 'alibi', cardId: 'c' },
      NOW,
    )
    expect(refused).toMatchObject({ status: 403, code: 'not-playing' })
  })

  it("plays for the caller's seat and returns engine errors as 409s", () => {
    const base = newGame(['s0', 's1', 's2'], SEED, NOW)
    const card = { id: 'dog', kind: 'watchdog' }
    const game: GameState = {
      ...base,
      seats: base.seats.map((s, i) => (i === base.turn.seat ? { ...s, hand: [card] } : s)),
    }
    const turn = game.seats[game.turn.seat]
    const other = game.seats.find((s) => s !== turn)!
    const play = { type: 'play', cardId: card.id } as const

    const wrong = draftOf(room(game), seated(3), other.id)
    expect(takeAction(wrong, play, NOW)).toMatchObject({ status: 409, code: 'not-your-turn' })
    expect(hasChanges(wrong)).toBe(false)

    const missing = draftOf(room(game), seated(3), turn.id)
    expect(takeAction(missing, { type: 'play', cardId: 'nope' }, NOW)).toMatchObject({
      status: 409,
      code: 'card-not-in-hand',
    })

    const d = draftOf(room(game), seated(3), turn.id)
    expect(takeAction(d, play, NOW)).toBeNull()
    expect(d.roomChanged).toBe(true)
    expect(d.room.game!.phase).toMatchObject({ kind: 'window', played: { seat: turn.id } })
  })

  it('settles the room in the same save when a pick ends the game', () => {
    const base = newGame(['s0', 's1', 's2'], SEED, NOW)
    const torch = { id: 't', kind: 'torch' }
    const hand = ['a', 'b', 'c', 'd'].map((id) => ({ id, kind: 'snatch' }))
    const game: GameState = {
      ...base,
      seats: [
        { ...base.seats[0], hand: [] },
        { ...base.seats[1], hand },
        { ...base.seats[2], hand: [], out: true },
      ],
      turn: { seat: 0, playsLeft: 1 },
      phase: {
        kind: 'choice',
        played: { seat: 's0', card: torch, target: 's1' },
        choices: [{ seat: 's1', pickFrom: 'own-hand', count: 3 }],
        deadline: NOW + 10_000,
      },
    }
    const people = [
      person('s0', 'seated', { stale: true }),
      person('s1', 'seated', { stale: true }),
      person('s2', 'left'),
      person('w', 'waiting'),
      person('x', 'watching'),
    ]
    const d = draftOf(room(game), people, 's1')
    applyPresence(d, NOW)
    expect(takeAction(d, { type: 'choose', cardIds: ['a', 'b', 'c'] }, NOW)).toBeNull()
    settle(d)
    expect(d.room.game!.phase).toEqual({ kind: 'over', winners: ['s1'], tie: false })
    expect(d.deletes.sort()).toEqual(['s0', 's2'])
    expect(d.promotions).toEqual(['w', 'x'])
  })
})

describe('startGame', () => {
  it('lets only the host start', () => {
    const d = draftOf(room(), seated(3), 's1')
    expect(errorOf(() => startGame(d, NOW, SEED))).toBe('403 not-host')
  })

  it('needs no game running and 3 seats', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const people = seated(3)
    expect(errorOf(() => startGame(draftOf(room(game), people, 's0'), NOW, SEED))).toBe(
      '409 game-running',
    )
    expect(errorOf(() => startGame(draftOf(room(), seated(2), null), NOW, SEED))).toBe(
      '401 unknown-token',
    )
    const two = seated(2)
    expect(errorOf(() => startGame(draftOf(room(), two, two[0].id), NOW, SEED))).toBe(
      '409 not-enough-players',
    )
  })

  it('deals the seated people in seat order and names every seat', () => {
    const people = [person('w', 'watching'), ...seated(4)]
    people.reverse()
    const d = draftOf(room(), people, 's0')
    startGame(d, NOW, SEED)
    expect(d.room.game!.seats.map((s) => s.id)).toEqual(['s0', 's1', 's2', 's3'])
    expect(d.room.seatNames).toEqual({ s0: 'S0', s1: 'S1', s2: 'S2', s3: 'S3' })
    expect(d.room.gameNumber).toBe(1)
    expect(d.roomChanged).toBe(true)
  })
})

describe('roomView', () => {
  it('lists players in seat order, then everyone else by join order', () => {
    const game = newGame(['s2', 's0', 's1'], SEED, NOW)
    const people = [person('w', 'waiting'), ...seated(3)]
    const view = roomView(draftOf(room(game), people, 's0'), 7, NOW)
    expect(view.room.people.map((p) => p.id)).toEqual(['s2', 's0', 's1', 'w'])
    expect(view.room.hostId).toBe('s0')
    expect(view.you).toEqual({ id: 's0', nickname: 'S0', status: 'seated' })
    expect(view.game!.you).toBe('s0')
    expect(view.serverNow).toBe(NOW)
  })

  it('marks people away who are stale or whose seat a bot plays', () => {
    let game = newGame(['s0', 's1', 's2'], SEED, NOW)
    game = { ...game, seats: game.seats.map((s) => (s.id === 's2' ? { ...s, away: true } : s)) }
    const people = seated(3)
    people[1].away = true
    const view = roomView(draftOf(room(game), people, 's0'), 7, NOW)
    expect(view.room.people.map((p) => [p.id, p.away])).toEqual([
      ['s0', false],
      ['s1', true],
      ['s2', true],
    ])
    expect(view.game!.seats.map((s) => s.away)).toEqual([false, false, true])
  })

  it('shows a watcher the table and nobody a hand', () => {
    const game = newGame(['s0', 's1', 's2'], SEED, NOW)
    const people = [...seated(3), person('w', 'watching')]
    const view = roomView(draftOf(room(game), people, 'w'), 7, NOW)
    expect(view.game!.you).toBeNull()
    expect(view.game!.hand).toBeNull()
    expect(roomView(draftOf(room(), people, null), 7, NOW)).toMatchObject({ you: null, game: null })
  })
})
