import { useEffect, useState } from 'react'
import type { LogEntry, PlayerView } from '../game/index.js'
import { GameOverPanel } from '../play/GameOverPanel.tsx'
import { PlayStatus } from '../play/PlayStatus.tsx'
import { describeLobby } from '../lobby/lobbyText.ts'
import { Table, seatingFor, turnText } from '../table/index.ts'
import { PREVIEW_NOW, PREVIEW_ROOM, previewGame, previewOver } from './previewGame.ts'

const NO_PLAY = { prompt: null, sending: false, error: null, target() {}, cancel() {} }

// Scratch, never merged.
export function Story() {
  const [beats] = useState(() => {
    const { game: base, names } = previewGame(4, {})
    const [you, magpie, fox] = base.seats.map((s) => s.id)
    let at = 100
    const now = PREVIEW_NOW
    let game: PlayerView = { ...base, turn: { seat: magpie, bonusPlays: 0 }, phase: { kind: 'play', deadline: now + 30_000 } }
    const list = [{ game, ms: 1000 }]
    const next = (over: Partial<PlayerView>, log: LogEntry[], ms: number) => {
      game = { ...game, ...over, log: [...game.log, ...log.map((e) => ({ ...e, at: at++ }))] }
      list.push({ game, ms })
    }
    const burgle = { id: 's1', kind: 'burgle' }
    const window = (alibis: { seat: string; card: { id: string; kind: string } }[]) =>
      ({ kind: 'window', played: { seat: magpie, card: burgle, target: you }, alibis, deadline: now + 7_000 }) as PlayerView['phase']
    next({ discard: [burgle, ...game.discard], phase: window([]) }, [{ at: 0, type: 'play', seat: magpie, card: burgle, target: you }], 3000)
    const decoy = game.hand!.find((c) => c.kind === 'decoy-trap')!
    next(
      { hand: game.hand!.filter((c) => c !== decoy), discard: [decoy, ...game.discard], phase: window([{ seat: you, card: decoy }]) },
      [{ at: 0, type: 'alibi', seat: you, card: decoy }], 3200)
    const raise = { id: 's2', kind: 'raise-dead' }
    next(
      { discard: [raise, ...game.discard], turn: { seat: fox, bonusPlays: 0 }, phase: { kind: 'window', played: { seat: fox, card: raise }, alibis: [], deadline: now + 7_000 } as PlayerView['phase'] },
      [{ at: 0, type: 'play', seat: fox, card: raise }], 2600)
    const last = { id: 's3', kind: 'burn' }
    next(
      { seats: game.seats.map((s) => (s.id === you ? s : { ...s, cardCount: 0, out: true, inFront: [] })), discard: [last, ...game.discard], phase: { kind: 'over', winners: [you], tie: false } },
      [{ at: 0, type: 'burned', seat: magpie, cards: [last] }], 60_000)
    return { list, names, you }
  })
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (step + 1 >= beats.list.length) return
    const id = setTimeout(() => setStep(step + 1), beats.list[step].ms)
    return () => clearTimeout(id)
  }, [step, beats])
  const { names, you } = beats
  const game = beats.list[step].game
  const seating = seatingFor(game, { names })
  const { people, hostId, you: me } = previewOver('host')
  const view = { version: 1, serverNow: PREVIEW_NOW, you: me, game, room: { ...PREVIEW_ROOM, people: people.map((p) => ({ ...p, isHost: p.id === hostId, away: false })), hostId, gameNumber: 3, seatNames: names } }
  return (
    <Table
      game={game}
      seating={seating}
      header={<span />}
      status={(moving) => (
        <PlayStatus game={game} names={names} play={NO_PLAY} moving={moving} now={() => PREVIEW_NOW} title={turnText(game, seating)}
          over={<GameOverPanel game={game} names={names} kitties={[]} lobby={describeLobby(view, me)} you={me} back={{ pending: false, error: null, press: async () => {}, clearError() {} }} />} />
      )}
    />
  )
}
