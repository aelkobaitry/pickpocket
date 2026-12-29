import { useEffect, useRef, useState } from 'react'
import type { RoomView } from '../live/index.js'
import { roomLink } from '../room/roomLink.ts'

export const COPIED_MS = 3_000

interface RoomLineProps {
  room: RoomView['room']
  // For the host alone, who may change who can find it.
  onSetPublic?: (isPublic: boolean) => void
  busy?: boolean
}

// Which room this is and how to get someone else in, over the lobby's table.
export function RoomLine({ room, onSetPublic, busy = false }: RoomLineProps) {
  const [copy, setCopy] = useState<'ready' | 'copied' | 'refused'>('ready')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const { code } = room
  const copied = copy === 'copied'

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
        {onSetPublic ? (
          <>
            <p className="room-about">
              {room.isPublic
                ? 'In the public list. Anyone can join.'
                : 'Hidden from the list. Only the code or link gets you in.'}
            </p>
            <div className="room-switch" role="group" aria-label="Who can find this room">
              {[true, false].map((isPublic) => (
                <button
                  key={String(isPublic)}
                  type="button"
                  aria-pressed={room.isPublic === isPublic}
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy && room.isPublic !== isPublic) onSetPublic(isPublic)
                  }}
                >
                  {isPublic ? 'Public' : 'Private'}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p>{room.isPublic ? 'Public room' : 'Private room'}</p>
        )}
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
        <button
          type="button"
          className="button button-small copy-link"
          data-copied={copied || undefined}
          onClick={() => void copyLink()}
        >
          {/* Both take the same place, so the button keeps its size. */}
          <span style={{ visibility: copied ? 'hidden' : undefined }}>Copy link</span>
          <span style={{ visibility: copied ? undefined : 'hidden' }}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path pathLength="1" d="M3.5 10.5 8 15 16.5 5.5" />
            </svg>
            Link copied
          </span>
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
