import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../live/index.js'
import type { RoomSummary } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { useHowToPlay } from '../rules/useHowToPlay.tsx'
import { JoinFan } from './JoinFan.tsx'
import { NicknameField } from './NicknameField.tsx'
import { NicknameTaken } from './NicknameTaken.tsx'
import { RoomRows } from './RoomRows.tsx'
import { ROOMS_FULL, cleanNickname, joinErrorText, nicknameProblem } from './joinText.ts'
import { useRoomList } from './useRoomList.ts'

// What went wrong, shown by what was pressed: the nickname box, Create room or the list.
interface Problem {
  at: 'nickname' | 'create' | 'list'
  text: string
}

const isCode = (error: unknown, code: string) => error instanceof ApiError && error.code === code

export function RoomsScreen({ rulesOpen = false }: { rulesOpen?: boolean } = {}) {
  const { api, tokens } = useRoom()
  const list = useRoomList()
  const [nickname, setNickname] = useState(() => tokens.nickname() ?? '')
  const [problem, setProblem] = useState<Problem | null>(null)
  const [pending, setPending] = useState<'create' | { join: string } | null>(null)
  const [taken, setTaken] = useState<{ room: RoomSummary; nickname: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const listNote = useRef<HTMLParagraphElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  const triedAgain = useRef(false)
  const rules = useHowToPlay(rulesOpen)
  const busy = pending !== null

  // The row pressed may be gone, or far down a long list from the note above it.
  useEffect(() => {
    if (problem?.at === 'list' && !taken) listNote.current?.focus()
  }, [problem, taken])

  // Try again goes away once it works, and would leave the focus nowhere.
  useEffect(() => {
    if (list.down || !triedAgain.current) return
    triedAgain.current = false
    listBox.current?.focus()
  }, [list.down])

  function badNickname(text: string): void {
    setProblem({ at: 'nickname', text })
    input.current?.focus()
  }

  function chosenNickname(): string | null {
    const found = nicknameProblem(nickname)
    if (found) badNickname(found)
    return found ? null : cleanNickname(nickname)
  }

  async function create() {
    if (busy || list.full) return
    const chosen = chosenNickname()
    if (chosen === null) return
    setPending('create')
    setProblem(null)
    try {
      // The token this saves takes this screen away.
      await api.create(chosen)
      tokens.setNickname(chosen)
      return
    } catch (error) {
      const text = joinErrorText(error)
      if (isCode(error, 'too-many-rooms')) list.noteFull()
      else if (isCode(error, 'bad-nickname')) badNickname(text)
      else setProblem({ at: 'create', text })
    }
    setPending(null)
  }

  async function join(room: RoomSummary, chosen: string) {
    setPending({ join: room.code })
    setProblem(null)
    try {
      await api.join(chosen, room.code)
      tokens.setNickname(chosen)
      return
    } catch (error) {
      const text = joinErrorText(error)
      if (isCode(error, 'nickname-taken')) setTaken({ room, nickname: chosen })
      else if (isCode(error, 'room-not-open')) {
        setTaken(null)
        setProblem({ at: 'list', text })
        list.refresh()
      } else if (isCode(error, 'bad-nickname') && !taken) badNickname(text)
      else setProblem({ at: 'list', text })
    }
    setPending(null)
  }

  function pick(room: RoomSummary) {
    if (busy) return
    const chosen = chosenNickname()
    if (chosen !== null) void join(room, chosen)
  }

  return (
    <>
      <main
        className="app-shell stone rooms-screen"
        inert={rules.open || taken !== null}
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
          <div className="rooms-create">
            <button
              type="button"
              className="button button-primary"
              aria-disabled={busy || list.full || undefined}
              aria-describedby={list.full ? 'rooms-full' : undefined}
              onClick={() => void create()}
            >
              {pending === 'create' ? 'Creating…' : 'Create room'}
            </button>
            {list.full && (
              <p id="rooms-full" className="note" role="status">
                {ROOMS_FULL}
              </p>
            )}
            <p className="form-error" role="alert">
              {problem?.at === 'create' && problem.text}
            </p>
          </div>
          {rules.button}
        </div>
        <div ref={listBox} className="rooms-list" role="region" aria-label="Rooms" tabIndex={-1}>
          {problem?.at === 'list' && !taken && (
            <p ref={listNote} className="note" tabIndex={-1}>
              {problem.text}
            </p>
          )}
          {list.down ? (
            <div className="rooms-box">
              <p role="status">Can’t reach the rooms. Check your connection.</p>
              <button
                type="button"
                className="button"
                aria-disabled={list.refreshing || undefined}
                onClick={() => {
                  if (list.refreshing) return
                  triedAgain.current = true
                  list.refresh()
                }}
              >
                {list.refreshing ? 'Trying again…' : 'Try again'}
              </button>
            </div>
          ) : list.rooms === null ? (
            <div className="rooms-box">
              <p role="status">Looking for rooms…</p>
            </div>
          ) : list.rooms.length === 0 ? (
            <div className="rooms-box">
              <h2>No public rooms yet</h2>
              <p>Create one and it shows up here for everyone.</p>
            </div>
          ) : (
            <RoomRows
              rooms={list.rooms}
              joining={typeof pending === 'object' && pending ? pending.join : null}
              busy={busy}
              onPick={pick}
            />
          )}
        </div>
      </main>
      {rules.dialog}
      {/* How to play may have been opened while the answer was on its way. */}
      {taken && !rules.open && (
        <NicknameTaken
          room={taken.room}
          taken={taken.nickname}
          busy={busy}
          error={problem?.text ?? null}
          onJoin={(chosen) => void join(taken.room, chosen)}
          onClose={() => {
            setTaken(null)
            setProblem(null)
          }}
        />
      )}
    </>
  )
}
