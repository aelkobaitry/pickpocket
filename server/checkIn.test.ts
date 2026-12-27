import { describe, expect, it } from 'vitest'
import { RULES, newGame, parseDeck } from '../src/game/index.js'
import type { GameState, Phase } from '../src/game/index.js'
import { DECK_FILE } from './deck.js'
import { kittyHash } from './kitty.js'
import { applyPresence, draftOf, hasChanges, isDue } from './room.js'
import type { Glance, Person, Room, Status } from './room.js'

const NOW = 1_000_000
const DECK = parseDeck(DECK_FILE)

const glanceOf = (game: GameState | null): Glance | null =>
  game && {
    rules: game.rules,
    phase: { deadline: null, kittyAt: null, ...game.phase },
    seats: game.seats.map(({ id, away }) => ({ id, away })),
  }

const room = (game: GameState | null): Room => ({
  id: 'r1',
  code: 'KTRWM',
  name: 'Fox’s room',
  isPublic: true,
  removed: [],
  makerId: null,
  version: 1,
  game,
  seatNames: game && {},
  gameNumber: 1,
})

const person = (id: string, status: Status, order: number): Person => ({
  id,
  nickname: id,
  status,
  seatOrder: status === 'seated' ? order : null,
  tokenHash: status === 'left' ? null : new Uint8Array(32),
  away: false,
  stale: false,
  staleInLobby: false,
  kitty: false,
})

const started = newGame(['ace', 'fox', 'yoda'], [1, 2, 3, 4], NOW, DECK, {}, ['yoda'])
const played = { seat: 'ace', card: started.seats[0].hand[0], target: 'fox' }
const at = (phase: Phase): GameState => ({ ...started, phase })
const seatAway = (id: string, away = true): GameState => ({
  ...at({ kind: 'play', deadline: NOW + 60_000 }),
  seats: started.seats.map((s) => (s.id === id ? { ...s, away } : s)),
})

const GAMES: Record<string, GameState | null> = {
  none: null,
  'a turn with time left': at({ kind: 'play', deadline: NOW + 1 }),
  'a turn that ran out': at({ kind: 'play', deadline: NOW }),
  'a kitty about to move': at({ kind: 'play', deadline: NOW + 60_000, kittyAt: NOW + 1 }),
  'a kitty whose moment came': at({ kind: 'play', deadline: NOW + 60_000, kittyAt: NOW }),
  'a window with time left': at({ kind: 'window', played, alibis: [], deadline: NOW + 1 }),
  'a window that ran out': at({ kind: 'window', played, alibis: [], deadline: NOW - 1 }),
  'ace marked away': seatAway('ace'),
  'fox marked away': seatAway('fox'),
  'a finished game': at({ kind: 'over', winners: ['ace'], tie: false }),
  'a game under older rules': { ...started, rules: (RULES - 1) as typeof RULES },
}

const base = (): Person[] => [
  person('ace', 'seated', 1),
  person('fox', 'seated', 2),
  { ...person('yoda', 'seated', 3), kitty: true, tokenHash: kittyHash() },
]
const change = (id: string, to: Partial<Person>) => (people: Person[]) =>
  people.map((p) => (p.id === id ? { ...p, ...to } : p))
const LEFT = { status: 'left', seatOrder: null, tokenHash: null } as const
const PEOPLE: Record<string, Person[]> = {
  everyone: base(),
  'nobody at all': [],
  'only the kitty': base().slice(2),
  'fox away for a moment': change('fox', { away: true })(base()),
  'fox quiet for 2 minutes': change('fox', { away: true, stale: true })(base()),
  'fox left': change('fox', LEFT)(base()),
  'fox deleted': base().filter((p) => p.id !== 'fox'),
  'both left': change('ace', LEFT)(change('fox', LEFT)(base())),
  'someone waiting': [...base(), person('late', 'waiting', 0)],
  'someone watching, quiet': [...base(), { ...person('late', 'watching', 0), stale: true }],
  'six seated and one watching': [
    ...base(),
    ...['p4', 'p5', 'p6'].map((id, i) => person(id, 'seated', 4 + i)),
    person('late', 'watching', 0),
  ],
  'seven seated': [
    ...base(),
    ...['p4', 'p5', 'p6', 'p7'].map((id, i) => person(id, 'seated', 4 + i)),
  ],
}

describe('a check-in', () => {
  for (const [game, state] of Object.entries(GAMES)) {
    it(`is due exactly when the full read would change something: ${game}`, () => {
      for (const [who, people] of Object.entries(PEOPLE)) {
        const callers = [null, ...people.filter((p) => p.tokenHash && !p.kitty).map((p) => p.id)]
        for (const me of callers) {
          for (const hidden of [false, true]) {
            const full = draftOf(room(state), people, me, hidden)
            applyPresence(full, NOW)
            expect(
              isDue(glanceOf(state), people, me, hidden, NOW),
              `${who}, asked by ${me ?? 'nobody'}${hidden ? ', hidden' : ''}`,
            ).toBe(hasChanges(full))
          }
        }
      }
    })
  }
})
