import { useEffect, useRef, useState } from 'react'
import type { RoomSummary, RoomsReply } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { useHowToPlay } from '../rules/useHowToPlay.tsx'
import { CreateRoom } from './CreateRoom.tsx'
import { EnterCode } from './EnterCode.tsx'
import { JoinFan } from './JoinFan.tsx'
import { NicknameField } from './NicknameField.tsx'
import { RoomRows } from './RoomRows.tsx'
import { RoomsDown } from './RoomsDown.tsx'
import {
  ROOMS_FULL,
  cleanNickname,
  isError,
  joinErrorText,
  nicknameProblem,
  noRoomText,
  removedText,
} from './joinText.ts'
import { useJoin } from './useJoin.tsx'
import { useRoomList } from './useRooms.ts'

// What went wrong, shown by the nickname box or over the list.
interface Problem {
  at: 'nickname' | 'list'
  text: string
}

// The Enter code dialog: the code being tried, if any, and why the last one didn't work.
interface Entering {
  typed: string
  trying: string | null
  error: string | null
}

export function RoomsScreen({ rulesOpen = false }: { rulesOpen?: boolean } = {}) {
  const { api, tokens } = useRoom()
  const list = useRoomList()
  const [nickname, setNickname] = useState(() => tokens.nickname() ?? '')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [creating, setCreating] = useState(false)
  // The dialog that asks who can join, open while this isn't null.
  const [making, setMaking] = useState<{ nickname: string; error: string | null } | null>(null)
  const [entering, setEntering] = useState<Entering | null>(null)
  // The answer that was showing when the server refused one room more: the next one knows better.
  const [refusedAt, setRefusedAt] = useState<RoomsReply | null | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const codeButton = useRef<HTMLButtonElement>(null)
  const [removedFrom] = useState(() => tokens.removedFrom())
  const listNote = useRef<HTMLParagraphElement>(null)
  const removedNote = useRef<HTMLParagraphElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  const triedAgain = useRef(false)
  const wasEntering = useRef(false)
  const rules = useHowToPlay(rulesOpen)
  const { join, joining, question } = useJoin(
    api.join,
    ({ why, text }) => {
      if (entering) {
        setEntering({
          typed: entering.typed,
          trying: null,
          error: why === 'closed' && entering.trying ? noRoomText(entering.trying) : text,
        })
      } else if (why === 'nickname') badNickname(text)
      else {
        setProblem({ at: 'list', text })
        if (why === 'closed') list.refresh()
      }
    },
    () => setEntering(null),
  )
  const busy = creating || joining !== null || !!entering?.trying
  const full = list.answer?.full || refusedAt === list.answer

  // The row pressed may be gone, or far down a long list from the note above it.
  useEffect(() => {
    if (problem?.at === 'list') listNote.current?.focus()
  }, [problem])

  // Said to a screen reader first of all, since nothing here was pressed.
  useEffect(() => {
    if (removedFrom) removedNote.current?.focus()
  }, [removedFrom])

  // Try again goes away once it works, and would leave the focus nowhere.
  useEffect(() => {
    if (list.down || !triedAgain.current) return
    triedAgain.current = false
    listBox.current?.focus()
  }, [list.down])

  // The question about a taken nickname can stand between the dialog and its button.
  useEffect(() => {
    if (wasEntering.current && !entering) codeButton.current?.focus()
    wasEntering.current = entering !== null
  }, [entering])

  // A room that won't have you back is gone from your list.
  const shut = new Set(tokens.removals().map((r) => r.code))
  const rooms = list.answer?.rooms.filter((room) => !shut.has(room.code)) ?? []

  function badNickname(text: string): void {
    setProblem({ at: 'nickname', text })
    input.current?.focus()
  }

  function chosenNickname(): string | null {
    const found = nicknameProblem(nickname)
    if (found) badNickname(found)
    return found ? null : cleanNickname(nickname)
  }

  async function create(chosen: string, isPublic: boolean) {
    setCreating(true)
    setMaking({ nickname: chosen, error: null })
    try {
      // The token this saves takes this screen away.
      await api.create(chosen, isPublic)
      tokens.setNickname(chosen)
      return
    } catch (error) {
      const text = joinErrorText(error)
      if (isError(error, 'too-many-rooms')) {
        setMaking(null)
        setRefusedAt(list.answer)
      } else setMaking({ nickname: chosen, error: text })
    }
    setCreating(false)
  }

  function pick(room: RoomSummary) {
    if (busy) return
    const chosen = chosenNickname()
    if (chosen === null) return
    setProblem(null)
    void join(room, chosen)
  }

  // Asked for first, since the question about a taken nickname names the room.
  async function enterCode(typed: string, code: string) {
    setEntering({ typed, trying: code, error: null })
    try {
      const room = await api.room(code)
      await join(room, cleanNickname(nickname))
    } catch (error) {
      const text = isError(error, 'room-not-open') ? noRoomText(code) : joinErrorText(error)
      setEntering({ typed, trying: null, error: text })
    }
  }

  return (
    <>
      <main
        className="app-shell stone rooms-screen"
        inert={rules.open || question !== null || entering !== null || making !== null}
        aria-busy={busy}
      >
        <div className="rooms-side">
          <JoinFan />
          <h1>Pickpocket</h1>
          <NicknameField
            id="nickname"
            ref={input}
            value={nickname}
            onChange={(next) => {
              setNickname(next)
              if (problem?.at === 'nickname') setProblem(null)
            }}
            problem={problem?.at === 'nickname' ? problem.text : null}
            readOnly={busy}
            enterKeyHint="done"
            // There are several things to do next, so Enter only puts the keyboard away.
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.currentTarget.blur()
              }
            }}
          />
          <div className="rooms-ways">
            <button
              type="button"
              className="button button-primary"
              aria-disabled={busy || full || undefined}
              aria-describedby={full ? 'rooms-full' : undefined}
              aria-haspopup="dialog"
              onClick={() => {
                if (busy || full) return
                const chosen = chosenNickname()
                if (chosen === null) return
                setProblem(null)
                setMaking({ nickname: chosen, error: null })
              }}
            >
              Create room
            </button>
            <button
              ref={codeButton}
              type="button"
              className="button"
              aria-haspopup="dialog"
              aria-disabled={busy || undefined}
              onClick={() => {
                if (busy || chosenNickname() === null) return
                setProblem(null)
                setEntering({ typed: '', trying: null, error: null })
              }}
            >
              Enter code
            </button>
            {full && (
              <p id="rooms-full" className="note" role="status">
                {ROOMS_FULL}
              </p>
            )}
          </div>
          {rules.button}
        </div>
        {removedFrom && problem?.at !== 'list' && (
          <p ref={removedNote} className="note rooms-removed" tabIndex={-1}>
            {removedText(removedFrom)}
          </p>
        )}
        <div ref={listBox} className="rooms-list" role="region" aria-label="Rooms" tabIndex={-1}>
          {problem?.at === 'list' && (
            <p ref={listNote} className="note" tabIndex={-1}>
              {problem.text}
            </p>
          )}
          {list.down ? (
            <RoomsDown
              refreshing={list.refreshing}
              onRetry={() => {
                triedAgain.current = true
                list.refresh()
              }}
            />
          ) : list.answer === null ? (
            <div className="rooms-box">
              <p role="status">Looking for rooms…</p>
            </div>
          ) : rooms.length === 0 ? (
            <div className="rooms-box">
              <h2>No public rooms yet</h2>
              <p>Create one and it shows up here for everyone, or enter a friend’s code.</p>
            </div>
          ) : (
            <RoomRows rooms={rooms} joining={joining} busy={busy} onPick={pick} />
          )}
        </div>
      </main>
      {rules.dialog}
      {/* How to play may have been opened while the answer was on its way. */}
      {!rules.open && question}
      {making && (
        <CreateRoom
          nickname={making.nickname}
          busy={creating}
          error={making.error}
          onCreate={(isPublic) => void create(making.nickname, isPublic)}
          onClose={() => setMaking(null)}
        />
      )}
      {entering && !question && (
        <EnterCode
          typed={entering.typed}
          busy={busy}
          error={entering.error}
          onEnter={(code) => void enterCode(entering.typed, code)}
          onType={(typed) => setEntering({ typed, trying: null, error: null })}
          onClose={() => setEntering(null)}
        />
      )}
    </>
  )
}
