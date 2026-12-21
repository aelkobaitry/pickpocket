import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { CARD_DEFS } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import './preview.css'
import { ChoicePanel } from '../play/ChoicePanel.tsx'
import { EventLog } from '../play/EventLog.tsx'
import { GameOverPanel } from '../play/GameOverPanel.tsx'
import { WindowPanel } from '../play/WindowPanel.tsx'
import { PlayStatus } from '../play/PlayStatus.tsx'
import { TurnPill } from '../play/TurnPill.tsx'
import {
  answerCardIds,
  cancelCards,
  counterCards,
  logLines,
  startPlay,
  waitingText,
} from '../play/playText.ts'
import { describeLobby } from '../lobby/lobbyText.ts'
import { JoinScreen } from '../join/JoinScreen.tsx'
import { createApi, createTokenStore } from '../live/index.js'
import type { RoomView } from '../live/index.js'
import { RoomContext } from '../room/context.ts'
import type { RoomHandle } from '../room/context.ts'
import { Card, CardStack, Pile, Table, seatingFor, turnText } from '../table/index.ts'
import type { Seating } from '../table/index.ts'
import type { CardSize } from '../table/index.ts'
import { reconcileOrder } from '../table/handOrder.ts'
import {
  PREVIEW_FIRST_TARGET,
  PREVIEW_NOW,
  previewGame,
  previewMotion,
  previewOver,
  previewSetup,
} from './previewGame.ts'
import type { PreviewOver } from './previewGame.ts'

const KINDS = CARD_DEFS.map((def) => def.kind)
const FULL_ART = CARD_DEFS.filter((def) => def.fullArt).map((def) => def.kind)
// The widths are a phone hand's biggest cards and a card in front of a seat (table.css).
const CARD_ROWS: { size: CardSize; w?: string; label: string }[] = [
  { size: 'large', label: 'Large cards' },
  { size: 'normal', w: '72px', label: 'Cards in a phone hand' },
  { size: 'normal', label: 'Cards in your hand' },
  { size: 'small', label: 'Small cards' },
  { size: 'small', w: 'calc(var(--card-w-small) * 0.65)', label: 'Cards in front of a seat' },
]

function TablePreview(props: Parameters<typeof previewGame>[1] & { players: number }) {
  const { game, names, hostId } = previewGame(props.players, props)
  const answers = answerCardIds(game)
  // Arranging works here too, kept in the page only.
  const [order, setOrder] = useState<string[] | null>(null)
  const hand =
    game.hand && order
      ? reconcileOrder(
          order,
          game.hand.map((card) => card.id),
        ).map((id) => game.hand!.find((card) => card.id === id)!)
      : game.hand
  const seating = seatingFor(game, { names, hostId })
  return (
    <Table
      game={game}
      seating={seating}
      turn={yourPill(game, seating)}
      ready={answers}
      hand={hand}
      onArrange={game.hand ? setOrder : undefined}
      showDiscard={props.discardShown !== undefined}
      header={<PreviewHeader />}
      note={props.watching ? <p className="watch-note">Someone watching sees no hand.</p> : null}
      status={
        <>
          <div className="play-status">
            {game.phase.kind === 'window' ? (
              <WindowPanel
                game={game}
                names={names}
                now={() => PREVIEW_NOW}
                alibi={{
                  held: cancelCards(game).length,
                  counters: counterCards(game).length,
                  sending: false,
                  ready: true,
                  answers,
                  error: null,
                  play() {},
                  counter() {},
                  onCard() {},
                }}
              />
            ) : game.phase.kind === 'choice' ? (
              <PreviewChoicePanel game={game} names={names} />
            ) : props.pair || props.combo ? (
              <PreviewPrompt
                game={game}
                names={names}
                first={props.combo ? PREVIEW_FIRST_TARGET : undefined}
              />
            ) : (
              <p className="play-waiting" data-your-turn={game.turn.seat === game.you || undefined}>
                {waitingText(game, names)}
                {game.phase.kind === 'play' && game.phase.optional && (
                  <>
                    {' '}
                    <button type="button" className="button button-small play-end-turn">
                      End turn
                    </button>
                  </>
                )}
              </p>
            )}
          </div>
          <EventLog lines={logLines(game, names)} />
        </>
      }
    />
  )
}

// The same pill the game shows while you have a card to play.
function yourPill(game: PlayerView, seating: Seating) {
  if (!seating.turn?.you || game.phase.kind !== 'play') return undefined
  return <TurnPill text={turnText(game, seating)} phase={game.phase} now={() => PREVIEW_NOW} />
}

// A short scripted game that loops, so every card movement can be watched on the real table.
function MotionPreview() {
  const [{ beats, names }] = useState(previewMotion)
  const [beat, setBeat] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => setBeat((b) => (b + 1) % beats.length), beats[beat].ms)
    return () => clearTimeout(id)
  }, [beat, beats])
  const game = beats[beat].game
  const seating = seatingFor(game, { names, hostId: 'p2' })
  return (
    <Table
      game={game}
      seating={seating}
      turn={yourPill(game, seating)}
      header={<PreviewHeader />}
      status={
        <>
          <div className="play-status">
            <p className="play-waiting" data-your-turn={game.turn.seat === game.you || undefined}>
              {waitingText(game, names)}
            </p>
          </div>
          <EventLog lines={logLines(game, names)} />
        </>
      }
    />
  )
}

// Play again does nothing here.
function OverPreview({ variant }: { variant: PreviewOver }) {
  const { game, names, hostId, people, you } = previewOver(variant)
  const view = {
    version: 1,
    serverNow: PREVIEW_NOW,
    room: {
      people: people.map((p) => ({ ...p, isHost: p.id === hostId, away: false })),
      hostId,
      gameNumber: 3,
      seatNames: names,
    },
    you,
    game,
  }
  return (
    <Table
      game={game}
      seating={seatingFor(game, { names, hostId })}
      header={<PreviewHeader />}
      status={
        <>
          <div className="play-status">
            <GameOverPanel
              game={game}
              names={names}
              lobby={describeLobby(view, you)}
              you={you}
              start={{ pending: false, error: null, start: async () => {}, clearError() {} }}
            />
          </div>
          <EventLog lines={logLines(game, names)} />
        </>
      }
    />
  )
}

function PreviewPrompt({
  game,
  names,
  first,
}: {
  game: PlayerView
  names: Readonly<Record<string, string>>
  first?: string
}) {
  const start = startPlay(game, game.hand![0].id, undefined, first)
  return (
    <PlayStatus
      game={game}
      names={names}
      play={{
        prompt: start && start.kind !== 'send' ? start : null,
        sending: false,
        error: null,
        target() {},
        cancel() {},
      }}
      now={() => PREVIEW_NOW}
    />
  )
}

// Picks work here so the panel can be tried, but nothing is sent.
function PreviewChoicePanel({
  game,
  names,
}: {
  game: PlayerView
  names: Readonly<Record<string, string>>
}) {
  const [picked, setPicked] = useState<string[]>([])
  const mine = game.phase.kind === 'choice' ? game.phase.mine : undefined
  const count = mine?.kind === 'cards' ? mine.count : 0
  const picks = mine?.kind === 'blind' ? mine.picks : []
  const [spots, setSpots] = useState<number[][]>(() => picks.map(() => []))
  return (
    <ChoicePanel
      game={game}
      names={names}
      now={() => PREVIEW_NOW}
      choice={{
        picked,
        spots,
        sending: false,
        sent: false,
        ready:
          picks.length > 0
            ? picks.every((pick, i) => spots[i].length === pick.count)
            : picked.length === count,
        error: null,
        toggle(cardId) {
          setPicked((was) => {
            if (was.includes(cardId)) return was.filter((id) => id !== cardId)
            if (count === 1) return [cardId]
            return was.length < count ? [...was, cardId] : was
          })
        },
        toggleSpot(pick, spot) {
          const wanted = picks[pick].count
          setSpots((was) =>
            was.map((row, i) => {
              if (i !== pick) return row
              if (row.includes(spot)) return row.filter((s) => s !== spot)
              if (wanted === 1) return [spot]
              return row.length < wanted ? [...row, spot] : row
            }),
          )
        },
        confirm() {},
        pickRarity() {},
      }}
    />
  )
}

// The join screen as someone arriving at a table of three sees it, with How to play open.
// Nothing here talks to the server.
function HowToPlayPreview() {
  const [room] = useState((): RoomHandle => {
    const people = ['Fox', 'Owl', 'Cat'].map((nickname, i) => ({
      id: `p${i + 1}`,
      nickname,
      status: 'seated' as const,
      isHost: i === 0,
      away: false,
    }))
    const view: RoomView = {
      version: 1,
      serverNow: PREVIEW_NOW,
      room: { people, hostId: 'p1', gameNumber: 0, seatNames: null },
      you: null,
      game: null,
    }
    return {
      view,
      status: 'SUBSCRIBED',
      connection: 'live',
      error: null,
      serverNow: () => PREVIEW_NOW,
      retry() {},
      api: createApi({
        token: () => null,
        fetchImpl: async () => new Response('{"error":"preview"}', { status: 503 }),
      }),
      tokens: createTokenStore(null, null),
    }
  })
  return (
    <RoomContext.Provider value={room}>
      <PreviewHeader />
      <JoinScreen rulesOpen />
    </RoomContext.Provider>
  )
}

function CardsPreview() {
  return (
    <main className="preview-cards felt">
      <PreviewHeader />
      {CARD_ROWS.map(({ size, w, label }) => {
        const style = w === undefined ? undefined : ({ '--w': w } as CSSProperties)
        return (
          <section key={label} aria-label={label}>
            {KINDS.map((kind) => (
              <Card key={kind} kind={kind} size={size} style={style} />
            ))}
            {FULL_ART.map((kind) => (
              <Card key={`${kind}-full`} kind={kind} art="full" size={size} style={style} />
            ))}
            <Card size={size} style={style} />
          </section>
        )
      })}
      <section aria-label="Stacks and piles">
        <CardStack count={0} />
        <CardStack count={1} />
        <CardStack count={12} />
        <Pile kind="draw" count={0} />
        <Pile kind="discard" count={0} />
      </section>
    </main>
  )
}

function PreviewHeader() {
  return (
    <nav className="preview-nav" aria-label="Previews">
      <strong>Pickpocket preview</strong>
      <a href="?preview=2">2 players</a>
      <a href="?preview=3">3 players</a>
      <a href="?preview=6">6 players</a>
      <a href="?preview=hand">Big hand</a>
      <a href="?preview=huge">Huge hand</a>
      <a href="?preview=watch">Watching</a>
      <a href="?preview=window">Cancel window</a>
      <a href="?preview=counter">Counterattack</a>
      <a href="?preview=pair">Dual Wield</a>
      <a href="?preview=combo">Two players</a>
      <a href="?preview=marks">Seat marks</a>
      <a href="?preview=choice">Take a card</a>
      <a href="?preview=give">Give a card</a>
      <a href="?preview=discard">Discard a card</a>
      <a href="?preview=rarity">Pick a rarity</a>
      <a href="?preview=more">Play another</a>
      <a href="?preview=retreat">No Retreat</a>
      <a href="?preview=shield">Shields in front</a>
      <a href="?preview=shield-2">Shields, 2 players</a>
      <a href="?preview=shield-3">Shields, 3 players</a>
      <a href="?preview=shield-4">Shields, 4 players</a>
      <a href="?preview=shield-5">Shields, 5 players</a>
      <a href="?preview=pick-wait">Someone picking</a>
      <a href="?preview=blind">Face-down pick</a>
      <a href="?preview=blind-explosion">Explosion pick</a>
      <a href="?preview=blind-wait">Picked from you</a>
      <a href="?preview=loot-again">Loot again</a>
      <a href="?preview=discard-pile">Discard pile</a>
      <a href="?preview=discard-pile-empty">Empty discard pile</a>
      <a href="?preview=over">Game over</a>
      <a href="?preview=over-tie">Tie</a>
      <a href="?preview=over-host">Play again</a>
      <a href="?preview=over-watch">Over, watching</a>
      <a href="?preview=your-turn">Your turn</a>
      <a href="?preview=motion">Motion</a>
      <a href="?preview=cards">Cards</a>
      <a href="?preview=how-to-play">How to play</a>
    </nav>
  )
}

export default function Preview({ mode }: { mode: string }) {
  const setup = previewSetup(mode)
  if (setup.kind === 'cards') return <CardsPreview />
  if (setup.kind === 'motion') return <MotionPreview />
  if (setup.kind === 'how-to-play') return <HowToPlayPreview />
  if (setup.kind === 'over') return <OverPreview variant={setup.variant} />
  return <TablePreview players={setup.players} {...setup.options} />
}
