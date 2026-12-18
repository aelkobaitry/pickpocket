import { useState } from 'react'
import { CARD_DEFS } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import './preview.css'
import { ChoicePanel } from '../play/ChoicePanel.tsx'
import { EventLog } from '../play/EventLog.tsx'
import { GameOverPanel } from '../play/GameOverPanel.tsx'
import { WindowPanel } from '../play/WindowPanel.tsx'
import { cancelCards, logLines, waitingText } from '../play/playText.ts'
import { describeLobby } from '../lobby/lobbyText.ts'
import { Card, CardStack, Pile, Table, seatingFor } from '../table/index.ts'
import { PREVIEW_NOW, previewGame, previewOver } from './previewGame.ts'
import type { PreviewChoice, PreviewOver } from './previewGame.ts'

const KINDS = CARD_DEFS.map((def) => def.kind)

function TablePreview(props: Parameters<typeof previewGame>[1] & { players: number }) {
  const { game, names, hostId } = previewGame(props.players, props)
  return (
    <Table
      game={game}
      seating={seatingFor(game, { names, hostId })}
      header={<PreviewHeader />}
      note={props.watching ? <p className="watch-note">Someone watching sees no hand.</p> : null}
      status={
        <div className="play-status">
          {game.phase.kind === 'window' ? (
            <WindowPanel
              game={game}
              names={names}
              now={() => PREVIEW_NOW}
              alibi={{
                held: cancelCards(game).length,
                sending: false,
                ready: true,
                error: null,
                play() {},
                onCard() {},
              }}
            />
          ) : game.phase.kind === 'choice' ? (
            <PreviewChoicePanel game={game} names={names} />
          ) : (
            <p className="play-waiting">{waitingText(game, names)}</p>
          )}
          <EventLog lines={logLines(game, names)} />
        </div>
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
        <div className="play-status">
          <GameOverPanel
            game={game}
            names={names}
            lobby={describeLobby(view, you)}
            you={you}
            start={{ pending: false, error: null, start: async () => {}, clearError() {} }}
          />
          <EventLog lines={logLines(game, names)} />
        </div>
      }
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
  const count = game.phase.kind === 'choice' ? (game.phase.mine?.count ?? 0) : 0
  return (
    <ChoicePanel
      game={game}
      names={names}
      now={() => PREVIEW_NOW}
      choice={{
        picked,
        sending: false,
        sent: false,
        ready: picked.length === count,
        error: null,
        toggle(cardId) {
          setPicked((was) => {
            if (was.includes(cardId)) return was.filter((id) => id !== cardId)
            if (count === 1) return [cardId]
            return was.length < count ? [...was, cardId] : was
          })
        },
        confirm() {},
      }}
    />
  )
}

function CardsPreview() {
  return (
    <main className="preview-cards felt">
      <PreviewHeader />
      {(['large', 'normal', 'small'] as const).map((size) => (
        <section key={size} aria-label={`${size} cards`}>
          {KINDS.map((kind) => (
            <Card key={kind} kind={kind} size={size} />
          ))}
          <Card size={size} />
        </section>
      ))}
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
      <a href="?preview=3">3 players</a>
      <a href="?preview=8">8 players</a>
      <a href="?preview=hand">Big hand</a>
      <a href="?preview=huge">Huge hand</a>
      <a href="?preview=watch">Watching</a>
      <a href="?preview=window">Cancel window</a>
      <a href="?preview=choice">Take a card</a>
      <a href="?preview=give">Give a card</a>
      <a href="?preview=burn">Burn cards</a>
      <a href="?preview=pick-wait">Someone picking</a>
      <a href="?preview=over">Game over</a>
      <a href="?preview=over-tie">Tie</a>
      <a href="?preview=over-host">Play again</a>
      <a href="?preview=over-watch">Over, watching</a>
      <a href="?preview=cards">Cards</a>
    </nav>
  )
}

const CHOICE_MODES: Partial<Record<string, PreviewChoice>> = {
  choice: 'rummage',
  rummage: 'rummage',
  give: 'give',
  burn: 'burn',
  'pick-wait': 'wait',
}

const OVER_MODES: Partial<Record<string, PreviewOver>> = {
  over: 'lost',
  'over-tie': 'tie',
  'over-host': 'host',
  'over-watch': 'watch',
}

export default function Preview({ mode }: { mode: string }) {
  if (mode === 'cards') return <CardsPreview />
  if (mode === 'hand') return <TablePreview players={4} handSize={20} />
  if (mode === 'huge') return <TablePreview players={4} handSize={45} />
  if (mode === 'watch') return <TablePreview players={8} watching />
  if (mode === 'window') return <TablePreview players={4} window />
  const over = OVER_MODES[mode]
  if (over) return <OverPreview variant={over} />
  const choice = CHOICE_MODES[mode]
  if (choice) return <TablePreview players={4} choice={choice} />
  const players = Math.min(8, Math.max(3, Number.parseInt(mode, 10) || 8))
  return <TablePreview players={players} />
}
