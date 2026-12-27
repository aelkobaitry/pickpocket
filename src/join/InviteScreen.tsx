import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useRoom } from '../room/context.ts'
import { JoinFan } from './JoinFan.tsx'
import { NicknameField } from './NicknameField.tsx'
import { RoomsDown } from './RoomsDown.tsx'
import {
  CLOSED_TEXT,
  CLOSED_TITLE,
  cleanNickname,
  nicknameProblem,
  seatsText,
  watchOnly,
} from './joinText.ts'
import { useJoin } from './useJoin.tsx'
import { useRoomByCode } from './useRooms.ts'

interface InviteScreenProps {
  code: string
  onSeeRooms: () => void
}

// What a room's link opens for someone who isn't in a room.
export function InviteScreen({ code, onSeeRooms }: InviteScreenProps) {
  const { api, tokens } = useRoom()
  const { answer: room, down, refreshing, refresh } = useRoomByCode(code)
  const [nickname, setNickname] = useState(() => tokens.nickname() ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const { join, joining, question } = useJoin(api.join, ({ why, text }) => {
    if (why === 'nickname') {
      setProblem(text)
      input.current?.focus()
      return
    }
    setError(text)
    if (why === 'closed') refresh()
  })
  const busy = joining !== null

  const seeRooms = (primary = false) => (
    <button
      type="button"
      className={`button${primary ? ' button-primary' : ''}`}
      aria-disabled={busy || undefined}
      onClick={() => {
        if (!busy) onSeeRooms()
      }}
    >
      See public rooms
    </button>
  )

  // Try again goes away once it works, and would leave the focus nowhere.
  const triedAgain = useRef(false)
  useEffect(() => {
    if (room === null || !triedAgain.current) return
    triedAgain.current = false
    input.current?.focus()
  }, [room])

  // Once the invitation shows it stays, so a lost connection doesn't take the box from someone typing.
  if (down && room === null) {
    return (
      <Frame>
        <RoomsDown
          refreshing={refreshing}
          onRetry={() => {
            triedAgain.current = true
            refresh()
          }}
        />
        {seeRooms()}
      </Frame>
    )
  }
  if (room === null) {
    return (
      <Frame>
        <p role="status">Looking for the room…</p>
      </Frame>
    )
  }
  if (room === 'closed') {
    return (
      <Frame>
        <ClosedText />
        {seeRooms(true)}
      </Frame>
    )
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || room === null || room === 'closed') return
    const found = nicknameProblem(nickname)
    setProblem(found)
    setError(null)
    if (found) input.current?.focus()
    else void join(room, cleanNickname(nickname))
  }

  return (
    <>
      <Frame inert={question !== null}>
        <p className="invite-text">
          You’re invited to <b>{room.name}</b>
          <span>{seatsText(room)}</span>
        </p>
        <form onSubmit={submit} noValidate aria-busy={busy}>
          <NicknameField
            id="nickname"
            ref={input}
            value={nickname}
            onChange={(next) => {
              setNickname(next)
              setProblem(null)
            }}
            problem={problem}
            readOnly={busy}
            enterKeyHint="go"
          />
          <button type="submit" className="button button-primary" aria-disabled={busy || undefined}>
            {busy ? 'Joining…' : `${watchOnly(room) ? 'Watch' : 'Join'} ${room.name}`}
          </button>
          <p className="form-error" role="alert">
            {error}
          </p>
        </form>
        {seeRooms()}
      </Frame>
      {question}
    </>
  )
}

function Frame({ inert, children }: { inert?: boolean; children: ReactNode }) {
  return (
    <main className="app-shell stone invite-screen" inert={inert}>
      <JoinFan />
      <h1>Pickpocket</h1>
      {children}
    </main>
  )
}

// Said when it turns out while someone types a nickname, too.
function ClosedText() {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <div className="invite-closed">
      <h2 ref={heading} tabIndex={-1}>
        {CLOSED_TITLE}
      </h2>
      <p>{CLOSED_TEXT}</p>
    </div>
  )
}
