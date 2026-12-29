import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { CARD_DEFS } from '../game/index.js'
import type { PlayerView } from '../game/index.js'
import './preview.css'
import { ChatFeed } from '../chat/ChatFeed.tsx'
import { ChoicePanel } from '../play/ChoicePanel.tsx'
import { GameOverPanel } from '../play/GameOverPanel.tsx'
import { WindowPanel } from '../play/WindowPanel.tsx'
import { PlayStatus } from '../play/PlayStatus.tsx'
import type { LogLine } from '../play/playText.ts'
import type { PlayControls } from '../play/usePlay.ts'
import { TurnStatus } from '../play/TurnStatus.tsx'
import {
  answerCardIds,
  cancelCards,
  counterCards,
  logLines,
  startPlay,
  waitingText,
} from '../play/playText.ts'
import { describeLobby } from '../lobby/lobbyText.ts'
import { Lobby } from '../lobby/Lobby.tsx'
import { InviteScreen } from '../join/InviteScreen.tsx'
import { MoveQuestion } from '../join/MoveQuestion.tsx'
import { RoomsScreen } from '../join/RoomsScreen.tsx'
import { createApi, createTokenStore } from '../live/index.js'
import type {
  ChatMessage,
  ChatState,
  LiveChat,
  RoomSummary,
  RoomView,
  RoomsReply,
} from '../live/index.js'
import { RoomContext } from '../room/context.ts'
import type { RoomHandle } from '../room/context.ts'
import { Card, CardStack, Pile, Table, seatingFor, turnText } from '../table/index.ts'
import type { Seating } from '../table/index.ts'
import type { CardSize } from '../table/index.ts'
import { Story } from './Story.tsx'
import { reconcileOrder } from '../table/handOrder.ts'
import {
  PREVIEW_FIRST_TARGET,
  PREVIEW_NOW,
  PREVIEW_ROOM,
  previewGame,
  previewMotion,
  previewOver,
  previewRooms,
  previewSaid,
  previewSetup,
} from './previewGame.ts'
import type { MotionScript, PreviewOver, PreviewRoomList } from './previewGame.ts'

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
  const { game, names, kitties } = previewGame(props.players, props)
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
  const seating = seatingFor(game, { names, kitties })
  const asked =
    props.pair || props.combo || props.target
      ? askedPlay(game, props.combo ? PREVIEW_FIRST_TARGET : undefined)
      : null
  const { prompt } = asked ?? {}
  return (
    <Table
      game={game}
      seating={seating}
      targets={
        prompt?.kind === 'pick' ? { ids: prompt.targets, busy: false, pick() {} } : undefined
      }
      ready={answers}
      hand={hand}
      onArrange={game.hand ? setOrder : undefined}
      showDiscard={props.discardShown !== undefined}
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
          ) : asked ? (
            <PlayStatus game={game} names={names} play={asked} now={() => PREVIEW_NOW} />
          ) : (
            <PreviewTurn game={game} names={names} seating={seating}>
              {game.phase.kind === 'play' && game.phase.optional && (
                <>
                  {' '}
                  <button type="button" className="button button-small play-end-turn">
                    End turn
                  </button>
                </>
              )}
            </PreviewTurn>
          )}
        </div>
      }
      chat={<PreviewChat newest={logLines(game, names)} talking={props.chat} />}
    />
  )
}

// The chat of a room that never talks to the server: `first` is said when it starts, and what you write
// goes nowhere.
function previewChat(first: ChatMessage[], you: string): LiveChat {
  let state: ChatState = { messages: [], sending: [], before: 0, draft: '', error: null }
  const listeners = new Set<() => void>()
  function show(next: Partial<ChatState>) {
    state = { ...state, ...next }
    for (const listener of listeners) listener()
  }
  return {
    start: () => show({ messages: first }),
    stop() {},
    getState: () => state,
    listen(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    write: (draft) => show({ draft }),
    async send() {
      const { messages, draft: text } = state
      const n = (messages.at(-1)?.n ?? 0) + 1
      const mine = { n, by: you, name: 'Wren', game: 1, line: Infinity, text }
      show({ messages: [...messages, mine], draft: '' })
    },
    dismiss: () => show({ error: null }),
  }
}

// The log, and with `talking` what people say, which all arrives just after the screen and so shows
// for its few seconds.
function PreviewChat({ newest, talking }: { newest: readonly LogLine[]; talking?: boolean }) {
  const [chat] = useState(() => previewChat(talking ? previewSaid('game') : [], 'p0'))
  const { messages } = useSyncExternalStore(chat.listen, chat.getState)
  useEffect(() => chat.start(), [chat])
  const here = !talking || messages.length > 0
  return <ChatFeed newest={here ? newest : []} chat={chat} game={1} you="p0" />
}

// A short scripted game that loops, so every card movement can be watched on the real table.
function MotionPreview({ script, players }: { script: MotionScript; players?: number }) {
  const [{ beats, names }] = useState(() => previewMotion(script, players))
  const [step, setStep] = useState(0)
  const beat = step % beats.length
  useEffect(() => {
    const id = setTimeout(() => setStep((s) => s + 1), beats[beat].ms)
    return () => clearTimeout(id)
  }, [step, beat, beats])
  const game = beats[beat].game
  const seating = seatingFor(game, { names })
  return (
    <Table
      game={game}
      key={script === 'deal' ? step : script}
      opening={script === 'deal'}
      seating={seating}
      header={<PreviewHeader />}
      status={
        <div className="play-status">
          <PreviewTurn game={game} names={names} seating={seating} />
        </div>
      }
      chat={<PreviewChat key={step - beat} newest={logLines(game, names)} />}
    />
  )
}

// Back to lobby does nothing here.
function OverPreview({ variant }: { variant: PreviewOver }) {
  const { game, names, hostId, people, you } = previewOver(variant)
  const view = {
    version: 1,
    serverNow: PREVIEW_NOW,
    room: {
      ...PREVIEW_ROOM,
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
      seating={seatingFor(game, { names })}
      header={<PreviewHeader />}
      status={
        <div className="play-status">
          <GameOverPanel
            game={game}
            names={names}
            kitties={[]}
            lobby={describeLobby(view, you)}
            you={you}
            back={{ pending: false, error: null, press: async () => {}, clearError() {} }}
          />
        </div>
      }
      chat={<PreviewChat newest={logLines(game, names)} />}
    />
  )
}

// The question a pressed card asks before it can be played; pressing its buttons does nothing.
function askedPlay(game: PlayerView, first?: string): PlayControls {
  const start = startPlay(game, game.hand![0].id, undefined, first)
  return {
    prompt: start && start.kind !== 'send' ? start : null,
    sending: false,
    error: null,
    target() {},
    cancel() {},
  }
}

// Whose turn it is, as PlayStatus shows it.
function PreviewTurn({
  game,
  names,
  seating,
  children,
}: {
  game: PlayerView
  names: Readonly<Record<string, string>>
  seating: Seating
  children?: ReactNode
}) {
  const yourTurn = game.turn.seat === game.you
  const waiting = (
    <p className="play-waiting" data-your-turn={yourTurn || undefined}>
      {waitingText(game, names)}
      {children}
    </p>
  )
  if (game.phase.kind !== 'play') return waiting
  return (
    <TurnStatus
      title={turnText(game, seating)}
      phase={game.phase}
      yourTurn={yourTurn}
      now={() => PREVIEW_NOW}
    >
      {waiting}
    </TurnStatus>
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

// A room that never talks to the server, for the screens before a game.
function previewRoom(
  nicknames: string[],
  me: string | null,
  kitties: string[] = [],
  fetchImpl: typeof fetch = async () => new Response('{"error":"preview"}', { status: 503 }),
): RoomHandle {
  const people = nicknames.map((nickname, i) => ({
    id: `p${i + 1}`,
    nickname,
    status: 'seated' as const,
    isHost: i === 0,
    away: false,
    ...(kitties.includes(nickname) ? { kitty: true as const } : {}),
  }))
  const you = people.find((person) => person.nickname === me)
  const view: RoomView | null = you
    ? {
        version: 1,
        serverNow: PREVIEW_NOW,
        room: { ...PREVIEW_ROOM, people, hostId: 'p1', gameNumber: 0, seatNames: null },
        you: { id: you.id, nickname: you.nickname, status: you.status },
        game: null,
      }
    : null
  return {
    view,
    status: 'SUBSCRIBED',
    connection: 'live',
    error: null,
    serverNow: () => PREVIEW_NOW,
    retry() {},
    api: createApi({ token: () => null, fetchImpl }),
    chat: previewChat(previewSaid('lobby'), 'p1'),
    tokens: createTokenStore(null, null),
  }
}

interface RoomsPreviewProps {
  list: PreviewRoomList
  rulesOpen?: boolean
  // Just after the host of another room removed you.
  removed?: boolean
}

// The room list, with a nickname filled in that someone in every room already has, so pressing a room
// opens the dialog that asks for another. Without a list the server can't be reached.
function RoomsPreview({ list, rulesOpen, removed }: RoomsPreviewProps) {
  const [room] = useState(() => {
    const rooms = previewRooms(list)
    const answer = (path: string): Response => {
      if (!rooms) throw new TypeError('preview')
      if (path === '/api/rooms') return Response.json(rooms satisfies RoomsReply)
      if (path.startsWith('/api/rooms?')) {
        return Response.json({ error: 'room-not-open' }, { status: 404 })
      }
      if (path === '/api/create') return Response.json({ error: 'busy' }, { status: 503 })
      return Response.json({ error: 'nickname-taken' }, { status: 409 })
    }
    const handle = previewRoom([], null, [], async (path) => answer(String(path)))
    handle.tokens.setNickname('Wren')
    if (removed) {
      handle.tokens.set('gone')
      handle.tokens.remove('gone', { code: 'BCDFG', name: 'Badger’s room' })
    }
    return handle
  })
  return (
    <RoomContext.Provider value={room}>
      <PreviewHeader />
      <RoomsScreen rulesOpen={rulesOpen} />
    </RoomContext.Provider>
  )
}

// What the link of a room opens; without one the room has closed.
function InvitePreview({ to }: { to: RoomSummary | null }) {
  const [room] = useState(() => {
    const handle = previewRoom([], null, [], async () =>
      to ? Response.json(to) : Response.json({ error: 'room-not-open' }, { status: 404 }),
    )
    handle.tokens.setNickname('Wren')
    return handle
  })
  return (
    <RoomContext.Provider value={room}>
      <PreviewHeader />
      <InviteScreen code="CDFGH" onSeeRooms={() => {}} />
    </RoomContext.Provider>
  )
}

// The link of another room, opened from the lobby of yours.
function MovePreview({ to }: { to: RoomSummary }) {
  const [room] = useState(() => previewRoom(['Wren', 'Otter'], 'Wren'))
  const view = room.view!
  return (
    <RoomContext.Provider value={room}>
      <PreviewHeader />
      <div className="behind" inert>
        <Lobby view={view} you={view.you!} />
      </div>
      <MoveQuestion
        from={view.room}
        you={view.you!}
        to={to}
        onStay={() => {}}
        onClosed={() => {}}
      />
    </RoomContext.Provider>
  )
}

// The lobby as its host sees it, or a guest, with two kitties and two seats still free.
function LobbyPreview({ me, isPublic }: { me: string; isPublic: boolean }) {
  const [room] = useState(() => {
    const names = ['Wren', 'Magpie', 'Patchie', 'Tumble']
    const handle = previewRoom(names, me, ['Patchie', 'Tumble'])
    const view = handle.view!
    return { ...handle, view: { ...view, room: { ...view.room, isPublic } } }
  })
  useEffect(() => room.chat.start(), [room])
  return (
    <RoomContext.Provider value={room}>
      <PreviewHeader />
      <Lobby view={room.view!} you={room.view!.you!} />
    </RoomContext.Provider>
  )
}

function CardsPreview() {
  return (
    <main className="preview-cards stone">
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

const LINKS = [
  ['2', '2 players'],
  ['3', '3 players'],
  ['6', '6 players'],
  ['hand', 'Big hand'],
  ['huge', 'Huge hand'],
  ['watch', 'Watching'],
  ['window', 'Cancel window'],
  ['counter', 'Counterattack'],
  ['pair', 'Dual Wield'],
  ['target', 'Pick a player'],
  ['combo', 'Two players'],
  ['kitties', 'Kitties'],
  ['kitties-target', 'Pick a kitty'],
  ['marks', 'Seat marks'],
  ['choice', 'Take a card'],
  ['give', 'Give a card'],
  ['discard', 'Discard a card'],
  ['rarity', 'Pick a rarity'],
  ['more', 'Play another'],
  ['retreat', 'No Retreat'],
  ['shield', 'Shields in front'],
  ['shield-2', 'Shields, 2 players'],
  ['shield-3', 'Shields, 3 players'],
  ['shield-4', 'Shields, 4 players'],
  ['shield-5', 'Shields, 5 players'],
  ['pick-wait', 'Someone picking'],
  ['blind', 'Face-down pick'],
  ['blind-explosion', 'Explosion pick'],
  ['blind-wait', 'Picked from you'],
  ['loot-again', 'Loot again'],
  ['discard-pile', 'Discard pile'],
  ['discard-pile-empty', 'Empty discard pile'],
  ['over', 'Game over'],
  ['over-tie', 'Tie'],
  ['over-host', 'Over, host'],
  ['over-watch', 'Over, watching'],
  ['your-turn', 'Your turn'],
  ['motion', 'Motion'],
  ['deal', 'Dealing'],
  ['stolen', 'Stolen cards'],
  ['force-field', 'Force field'],
  ['chat', 'Chat'],
  ['cards', 'Cards'],
  ['how-to-play', 'How to play'],
  ['rooms', 'Rooms'],
  ['rooms-empty', 'No rooms'],
  ['rooms-20', '20 rooms'],
  ['rooms-down', 'Rooms, no connection'],
  ['removed', 'Removed by a host'],
  ['invite', 'Invitation'],
  ['invite-watch', 'Invited to a game'],
  ['invite-closed', 'Link of a closed room'],
  ['move', 'Leave for another room'],
  ['lobby', 'Lobby'],
  ['lobby-private', 'Private lobby'],
  ['lobby-guest', 'Lobby, guest'],
]

function PreviewHeader() {
  return (
    <nav className="preview-nav" aria-label="Previews">
      <strong>Pickpocket preview</strong>
      {LINKS.map(([mode, label]) => (
        <a key={mode} href={`/previews/${mode}`}>
          {label}
        </a>
      ))}
    </nav>
  )
}

export default function Preview({ mode }: { mode: string }) {
  const setup = previewSetup(mode)
  if (setup.kind === 'cards') return <CardsPreview />
  if (location.pathname.endsWith('/story')) return <Story />
  if (setup.kind === 'motion')
    return <MotionPreview script={setup.script} players={setup.players} />
  if (setup.kind === 'how-to-play') return <RoomsPreview list="rooms" rulesOpen />
  if (setup.kind === 'rooms') return <RoomsPreview list={setup.list} removed={setup.removed} />
  if (setup.kind === 'invite') return <InvitePreview to={setup.to} />
  if (setup.kind === 'move') return <MovePreview to={setup.to} />
  if (setup.kind === 'lobby') return <LobbyPreview me={setup.me} isPublic={setup.isPublic} />
  if (setup.kind === 'over') return <OverPreview variant={setup.variant} />
  return <TablePreview players={setup.players} {...setup.options} />
}
