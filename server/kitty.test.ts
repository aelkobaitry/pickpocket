import { describe, expect, it } from 'vitest'
import { newGame, parseDeck } from '../src/game/index.js'
import type { GameState } from '../src/game/index.js'
import { DECK_FILE } from './deck.js'
import { ApiError } from './errors.js'
import { KITTY_NAMES, isKittyHash, kittyHash, pickKittyName } from './kitty.js'
import {
  addKitty,
  addPerson,
  applyPresence,
  draftOf,
  hostId,
  removeKitty,
  removePerson,
  roomView,
  settle,
  startGame,
} from './room.js'
import type { Person, Room, Status } from './room.js'
import { hashToken, newToken } from './token.js'

const NOW = 1_000_000
const SEED = [1, 2, 3, 4]
const DECK = parseDeck(DECK_FILE)

let nextOrder = 1
function person(id: string, status: Status = 'seated', extra: Partial<Person> = {}): Person {
  return {
    id,
    nickname: id,
    status,
    seatOrder: status === 'seated' ? nextOrder++ : null,
    tokenHash: status === 'left' ? null : new Uint8Array(32),
    away: false,
    stale: false,
    kitty: false,
    ...extra,
  }
}
const kitty = (nickname: string) =>
  person(nickname, 'seated', { kitty: true, tokenHash: kittyHash() })

function room(game: GameState | null = null): Room {
  return {
    id: 'main',
    version: 1,
    game,
    seatNames: game ? Object.fromEntries(game.seats.map((s) => [s.id, s.id])) : null,
    gameNumber: 1,
  }
}
const running = (people: string[], kitties: string[]) =>
  newGame([...people, ...kitties], SEED, NOW, DECK, {}, kitties)
const over = (people: string[], kitties: string[]): GameState => ({
  ...running(people, kitties),
  phase: { kind: 'over', winners: [people[0]], tie: false },
})

function errorOf(fn: () => unknown): string | undefined {
  try {
    fn()
  } catch (error) {
    if (error instanceof ApiError) return `${error.status} ${error.code}`
    throw error
  }
  return undefined
}

describe('kitty names and rows', () => {
  it('has the owner’s six names and picks among those nobody in the room has', () => {
    expect([...KITTY_NAMES].sort()).toEqual(['Cleo', 'Leia', 'Patchie', 'Skye', 'Tumble', 'Yoda'])
    const picked = new Set([0, 0.2, 0.4, 0.6, 0.8, 0.999].map((roll) => pickKittyName([], roll)))
    expect(picked.size).toBe(6)
    const taken = ['yoda', 'PATCHIE', 'Skye', 'Tumble', 'Leia']
    for (const roll of [0, 0.5, 0.999]) expect(pickKittyName(taken, roll)).toBe('Cleo')
    expect(pickKittyName(KITTY_NAMES, 0.5)).toBeNull()
  })

  it('marks rows in a way no person’s token does', () => {
    const [one, two] = [kittyHash(), kittyHash()]
    expect(one).toHaveLength(32)
    expect(Buffer.from(one).equals(two)).toBe(false)
    expect(isKittyHash(one)).toBe(true)
    expect(isKittyHash(hashToken(newToken()))).toBe(false)
    expect(isKittyHash(null)).toBe(false)
  })
})

describe('adding and removing', () => {
  it('seats one kitty a time up to six players, with names that never repeat', () => {
    const d = draftOf(room(), [person('ace')], 'ace')
    for (let i = 0; i < 5; i++) addKitty(d, `k${i}`, 0.99)
    expect(errorOf(() => addKitty(d, 'k5', 0))).toBe('409 table-full')
    expect(d.people.filter((p) => p.kitty && p.status === 'seated')).toHaveLength(5)
    expect(new Set(d.people.map((p) => p.nickname)).size).toBe(6)
    expect(d.inserts).toHaveLength(5)
    const orders = d.people.map((p) => p.seatOrder!)
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
  })

  it('is the host’s alone, and only between games', () => {
    const people = [person('ace'), person('bea'), kitty('Yoda')]
    const guest = draftOf(room(), people, 'bea')
    expect(errorOf(() => addKitty(guest, 'k', 0))).toBe('403 not-host')
    expect(errorOf(() => removeKitty(guest, 'Yoda'))).toBe('403 not-host')
    const playing = draftOf(room(running(['ace', 'bea'], ['Yoda'])), people, 'ace')
    expect(errorOf(() => addKitty(playing, 'k', 0))).toBe('409 game-running')
    expect(errorOf(() => removeKitty(playing, 'Yoda'))).toBe('409 game-running')
    const after = draftOf(room(over(['ace', 'bea'], ['Yoda'])), people, 'ace')
    expect(errorOf(() => addKitty(after, 'k', 0))).toBeUndefined()
  })

  it('removes kitties and nobody else, and the seat goes to whoever waits', () => {
    const people = [person('ace'), person('bea'), kitty('Yoda'), kitty('Skye')]
    people.push(kitty('Cleo'), kitty('Leia'), person('late', 'watching'))
    const d = draftOf(room(), people, 'ace')
    expect(errorOf(() => removeKitty(d, 'bea'))).toBe('409 not-a-kitty')
    expect(errorOf(() => removeKitty(d, 'nobody'))).toBe('409 not-a-kitty')
    removeKitty(d, 'Skye')
    settle(d)
    expect(d.deletes).toEqual(['Skye'])
    expect(d.promotions).toEqual(['late'])
  })

  it('says so when people have taken every name', () => {
    const watchers = KITTY_NAMES.map((name) => person(name, 'watching'))
    const d = draftOf(room(), [person('ace'), ...watchers], 'ace')
    expect(errorOf(() => addKitty(d, 'k', 0))).toBe('409 no-kitty-left')
  })
})

describe('kitties in the room', () => {
  it('are never the host, even with the only person away', () => {
    const people = [kitty('Yoda'), person('ace', 'seated', { away: true })]
    expect(hostId(people)).toBe('ace')
    expect(hostId([kitty('Yoda')])).toBeNull()
  })

  it('play the game they are dealt into, shown as kitties', () => {
    const d = draftOf(room(), [person('ace'), kitty('Yoda')], 'ace')
    startGame(d, NOW, SEED)
    settle(d)
    expect(d.room.game!.seats.map((s) => s.kitty)).toEqual([undefined, true])
    expect(d.room.seatNames).toEqual({ ace: 'ace', Yoda: 'Yoda' })
    const { people } = roomView(d, 2, NOW).room
    expect(people.map((p) => [p.nickname, p.kitty, p.away])).toEqual([
      ['ace', undefined, false],
      ['Yoda', true, false],
    ])
  })

  it('leave the lobby with the last person', () => {
    const d = draftOf(room(), [person('ace'), kitty('Yoda'), kitty('Cleo')], 'ace')
    removePerson(d, NOW)
    settle(d)
    expect(d.deletes).toEqual(['ace', 'Yoda', 'Cleo'])
    const stale = draftOf(room(), [person('ace', 'seated', { stale: true }), kitty('Yoda')], null)
    applyPresence(stale, NOW)
    expect(stale.people).toEqual([])
  })

  it('stay for someone still waiting, who gets the seat and the host’s buttons', () => {
    const people = [person('ace'), kitty('Yoda'), person('bea', 'watching')]
    const d = draftOf(room(), people, 'ace')
    removePerson(d, NOW)
    settle(d)
    expect(d.people.map((p) => p.id)).toEqual(['Yoda', 'bea'])
    expect(hostId(d.people)).toBe('bea')
  })

  it('end their game when the last person playing leaves or stays gone', () => {
    const game = running(['ace', 'bea'], ['Yoda'])
    const seats = () => [person('ace'), person('bea', 'left'), kitty('Yoda')]
    const d = draftOf(room(game), seats(), 'ace')
    removePerson(d, NOW)
    settle(d)
    expect(d.room.game).toBeNull()
    expect(d.people).toEqual([])

    const watched = [...seats(), person('late', 'watching')]
    watched[0].stale = true
    const gone = draftOf(room(game), watched, null)
    applyPresence(gone, NOW)
    expect(gone.room.game).toBeNull()
    expect(gone.people.map((p) => p.id)).toEqual(['Yoda', 'late'])
  })

  it('play on while one person is in the game, back or only away for a moment', () => {
    const game = running(['ace', 'bea'], ['Yoda'])
    const people = [
      person('ace', 'seated', { away: true }),
      person('bea', 'left'),
      kitty('Yoda'),
      person('late', 'watching'),
    ]
    const d = draftOf(room(game), people, null)
    applyPresence(d, NOW)
    expect(d.room.game).not.toBeNull()
    people[0].stale = true
    const back = draftOf(room(game), people, 'ace')
    applyPresence(back, NOW)
    expect(back.room.game).not.toBeNull()
  })

  it('a game without kitties still plays on for people who left', () => {
    const game = newGame(['ace', 'bea'], SEED, NOW, DECK)
    const people = [person('ace'), person('bea', 'left'), person('late', 'watching')]
    const d = draftOf(room(game), people, 'ace')
    removePerson(d, NOW)
    settle(d)
    expect(d.room.game).not.toBeNull()
  })

  it('don’t hold a finished game on the table', () => {
    const people = [person('ace', 'left'), kitty('Yoda'), person('late', 'watching')]
    const d = draftOf(room(over(['ace'], ['Yoda'])), people, 'late')
    settle(d)
    expect(d.room.game).toBeNull()
  })

  it('leave the free seats to people', () => {
    const d = draftOf(room(), [person('ace'), kitty('Yoda')], null)
    expect(addPerson(d, { id: 'x', nickname: 'Zed', tokenHash: new Uint8Array(32) })).toBe('seated')
    expect(d.people.at(-1)!.kitty).toBe(false)
  })
})
