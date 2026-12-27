import type { PlayerView } from '../game/index.js'
import type { LobbySummary } from '../lobby/lobbyText.ts'
import type { RoomView } from '../live/index.js'
import { listOf, namedSeats, seatList } from './playText.ts'
import type { NamedSeat } from './playText.ts'

type Names = Readonly<Record<string, string>>
type You = NonNullable<RoomView['you']>

export interface Standing {
  place: number
  seats: string[]
  won: boolean
}

// Last out ranks highest; the engine never lists a sole winner in finishOrder.
export function standings(game: PlayerView): Standing[] {
  if (game.phase.kind !== 'over') return []
  const { winners } = game.phase
  const winning = new Set(winners)
  const out = game.finishOrder.filter((group) => !group.every((id) => winning.has(id)))
  const result: Standing[] = []
  let ahead = 0
  for (const [i, group] of [winners, ...out.slice().reverse()].entries()) {
    if (group.length === 0) continue
    result.push({ place: ahead + 1, seats: group.slice(), won: i === 0 })
    ahead += group.length
  }
  return result
}

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13
  const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${suffix}`
}

export interface StandingRow {
  key: string
  place: string
  seats: NamedSeat[]
  won: boolean
  you: boolean
}

export interface ResultSummary {
  headline: string
  // Your own place when you played and didn't win; the headline already says a win.
  yours: string | null
  rows: StandingRow[]
}

export function resultSummary(game: PlayerView, names: Names): ResultSummary | null {
  if (game.phase.kind !== 'over') return null
  const { winners, tie } = game.phase
  const list = (ids: readonly string[]) => seatList(game, names, ids)
  const headline = tie ? `${list(winners)} tied for the win.` : `${list(winners)} won the game.`
  const table = standings(game)
  const mine = table.find((s) => game.you !== null && s.seats.includes(game.you))
  let yours: string | null = null
  if (mine && !mine.won) {
    const others = mine.seats.filter((id) => id !== game.you).map((id) => names[id] ?? 'Player')
    yours =
      others.length === 0
        ? `You finished ${ordinal(mine.place)}.`
        : `You tied for ${ordinal(mine.place)} with ${listOf(others)}.`
  }
  return {
    headline,
    yours,
    rows: table.map((s) => ({
      key: s.seats.join(' '),
      place: s.seats.length > 1 ? `Tied ${ordinal(s.place)}` : ordinal(s.place),
      seats: namedSeats(game, names, s.seats),
      won: s.won,
      you: game.you !== null && s.seats.includes(game.you),
    })),
  }
}

export interface NextGameSummary {
  seated: string
  // Where you stand for the next game, when it isn't plainly the seat you just played in.
  note: string | null
  // For everyone but the host: who takes the table back to the lobby.
  wait: string | null
}

// Past this many, the seated list is a count, so six players still leave the piles room on a phone.
const MAX_SEATED_NAMES = 4

export function nextGameSummary(lobby: LobbySummary, you: You, game: PlayerView): NextGameSummary {
  const seatedNames = lobby.seated.map((p) => (p.id === you.id ? 'you' : p.nickname))
  let note: string | null = null
  if (you.status === 'seated' && game.you === null) note = 'You have a seat in the next game.'
  else if (you.status === 'waiting') note = 'You’re in line for a seat in the next game.'
  else if (you.status === 'watching') {
    note = 'You’re watching. You’ll get a seat if one frees up.'
  }
  const youToo = you.status === 'seated' && note === null ? ', including you' : ''
  let seated: string
  if (seatedNames.length === 0) seated = 'Nobody is seated for the next game yet.'
  else if (seatedNames.length > MAX_SEATED_NAMES) {
    seated = `${seatedNames.length} seated for the next game${youToo}.`
  } else seated = `Seated for the next game: ${listOf(seatedNames)}.`
  let wait: string | null = null
  if (!lobby.isHost) {
    wait = lobby.host
      ? `Waiting for ${lobby.host.nickname} to go back to the lobby.`
      : 'Waiting for someone to take a seat.'
  }
  return { seated, note, wait }
}
