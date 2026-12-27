import { useEffect, useRef, useState } from 'react'
import type { RoomView } from '../live/index.js'
import { roomLink } from '../room/roomLink.ts'

export const COPIED_MS = 3_000

// Which room this is and how to get someone else in, over the lobby's table.
export function RoomLine({ room }: { room: RoomView['room'] }) {
  const [copy, setCopy] = useState<'ready' | 'copied' | 'refused'>('ready')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  // The room from before there were several has neither.
  if (!room.code || !room.name) return null
  const { code } = room

  async function copyLink() {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(roomLink(code))
      setCopy('copied')
      timer.current = setTimeout(() => setCopy('ready'), COPIED_MS)
    } catch {
      setCopy('refused')
    }
  }

  return (
    <header className="lobby-room">
      <div className="lobby-room-name">
        <h2>{room.name}</h2>
        <p>{room.isPublic ? 'Public room' : 'Private room'}</p>
      </div>
      <div className="lobby-room-code">
        <p>
          Code{' '}
          <b className="room-code" aria-hidden="true">
            {code}
          </b>
          {/* Read out letter by letter, since it spells nothing. */}
          <span className="visually-hidden">{[...code].join(' ')}</span>
        </p>
        <button type="button" className="button button-small" onClick={() => void copyLink()}>
          {copy === 'copied' ? 'Link copied' : 'Copy link'}
        </button>
        {copy === 'refused' && (
          <p className="room-link">
            Copy it from here:{' '}
            <input
              readOnly
              autoFocus
              value={roomLink(code)}
              aria-label="Link to this room"
              onFocus={(event) => event.currentTarget.select()}
            />
          </p>
        )}
      </div>
    </header>
  )
}
