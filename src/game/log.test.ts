import { CARD_DEFS } from './cards'
import type { DeckList } from './deck'
import { advance, newGame } from './engine'
import { LOG_KEEP, LOG_MAX, logEnd, trimLog } from './log'
import type { GameState, LogEntry } from './types'
import { viewFor } from './view'
import { logLines } from '../play/playText'
import { continues, motionSteps } from '../motion/steps'

const T0 = 1_000_000
const DECK: DeckList = Object.fromEntries(
  CARD_DEFS.map((d) => [d.kind, d.rarity === 'legendary' ? 2 : 4]),
)
const NAMES = { p0: 'Ace', p1: 'Bea', p2: 'Cy', p3: 'Dee', p4: 'Eve', p5: 'Fay' }

// Every state of a whole game that kitties play, once with the full log and once cut at each save.
function playOut(players: number, seed: number): { full: GameState; short: GameState }[] {
  const ids = Object.keys(NAMES).slice(0, players)
  let full = newGame(ids, [seed, players, 3, 4], T0, DECK, {}, ids)
  let short = trimLog(full)
  const states = [{ full, short }]
  while (full.phase.kind !== 'over') {
    const at = full.phase.kittyAt ?? full.phase.deadline
    full = advance(full, at)
    short = trimLog(advance(short, at))
    states.push({ full, short })
  }
  return states
}

const GAMES = [2, 3, 4, 6].flatMap((players) =>
  Array.from({ length: 8 }, (_, seed) => ({ players, seed: seed + 1 })),
)

describe('trimLog', () => {
  it.each(GAMES)('plays the same game with a cut log: $players players, deal $seed', (game) => {
    const states = playOut(game.players, game.seed)
    for (const { full, short } of states) {
      const { log, logStart: none, ...rest } = full
      const { log: kept, logStart = 0, ...shortRest } = short
      expect(none).toBe(0)
      expect(shortRest).toEqual(rest)
      expect(kept).toEqual(log.slice(logStart))
      expect(logEnd(short)).toBe(log.length)
    }
    expect(states.at(-1)!.full.phase.kind).toBe('over')
  })

  it.each(GAMES)('shows the same lines: $players players, deal $seed', (game) => {
    for (const { full, short } of playOut(game.players, game.seed)) {
      for (const viewer of ['p0', null]) {
        const shown = logLines(viewFor(short, viewer), NAMES, 6)
        expect(shown).toEqual(logLines(viewFor(full, viewer), NAMES, 6))
      }
    }
  })

  it.each(GAMES)('moves the same cards: $players players, deal $seed', (game) => {
    const states = playOut(game.players, game.seed)
    for (const missed of [1, 3]) {
      for (let i = missed; i < states.length; i++) {
        const [before, after] = [states[i - missed], states[i]]
        expect(motionSteps(viewFor(before.short, 'p0'), viewFor(after.short, 'p0'))).toEqual(
          motionSteps(viewFor(before.full, 'p0'), viewFor(after.full, 'p0')),
        )
      }
    }
  })

  it('leaves a short log alone, and cuts a long one at the start of a turn', () => {
    const base = newGame(['p0', 'p1', 'p2'], [1, 2, 3, 4], T0, DECK)
    const entry = (i: number): LogEntry =>
      i % 3 === 0
        ? { at: i, type: 'turn', seat: 'p0', drew: true }
        : { at: i, type: 'pass', seat: 'p0' }
    const logged = (n: number) => ({ ...base, log: Array.from({ length: n }, (_, i) => entry(i)) })
    expect(trimLog(logged(LOG_MAX)).log).toHaveLength(LOG_MAX)
    expect(trimLog(logged(LOG_MAX)).logStart).toBe(0)

    const cut = trimLog(logged(LOG_MAX + 1))
    expect(cut.log[0]).toMatchObject({ type: 'turn' })
    expect(cut.log.length).toBeGreaterThanOrEqual(LOG_KEEP)
    expect(cut.log.length).toBeLessThan(LOG_KEEP + 3)
    expect(cut.logStart).toBe(LOG_MAX + 1 - cut.log.length)

    const oneTurn = { ...base, log: [entry(0), ...Array.from({ length: 60 }, () => entry(1))] }
    expect(trimLog(oneTurn).log).toHaveLength(61)
  })

  it('leaves the whole log of a game started before logs were cut', () => {
    const { logStart: _, ...older } = playOut(6, 1).at(-1)!.full
    expect(older.log.length).toBeGreaterThan(LOG_MAX)
    expect(trimLog(older)).toBe(older)
  })

  it('animates nothing for a browser that missed entries the log has dropped', () => {
    const states = playOut(6, 1)
    const first = viewFor(states[0].short, 'p0')
    const last = viewFor(states.at(-1)!.short, 'p0')
    expect(last.logStart).toBeGreaterThan(1)
    expect(continues(first, last)).toBe(false)
    expect(motionSteps(first, last)).toEqual([])
  })
})
