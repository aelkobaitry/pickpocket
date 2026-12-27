import { useLayoutEffect, useRef, useState } from 'react'
import type { RoomSummary } from '../live/index.js'
import { useRoom } from '../room/context.ts'
import { NicknameTaken } from './NicknameTaken.tsx'
import { isError, joinErrorText } from './joinText.ts'

export interface JoinFailure {
  why: 'closed' | 'nickname' | 'other'
  text: string
}

interface Taken {
  room: RoomSummary
  nickname: string
  error: string | null
}

// Going into a room, with the question asked when someone there already has the nickname. A join that
// works saves a token, which takes the caller's screen away.
export function useJoin(
  enter: (nickname: string, code: string) => Promise<unknown>,
  onFail: (failure: JoinFailure) => void,
  // The question was put away without joining.
  onCancel?: () => void,
) {
  const { tokens } = useRoom()
  const [joining, setJoining] = useState<string | null>(null)
  const [taken, setTaken] = useState<Taken | null>(null)
  // By the time a join fails, the caller has moved on from the render that asked for it.
  const fail = useRef(onFail)
  useLayoutEffect(() => {
    fail.current = onFail
  })

  async function join(room: RoomSummary, nickname: string) {
    setJoining(room.code)
    try {
      await enter(nickname, room.code)
      tokens.setNickname(nickname)
      return
    } catch (error) {
      const text = joinErrorText(error)
      if (isError(error, 'nickname-taken')) setTaken({ room, nickname, error: null })
      else if (isError(error, 'room-not-open')) {
        setTaken(null)
        fail.current({ why: 'closed', text })
      } else if (taken) setTaken({ ...taken, error: text })
      else fail.current({ why: isError(error, 'bad-nickname') ? 'nickname' : 'other', text })
    }
    setJoining(null)
  }

  const question = taken && (
    <NicknameTaken
      room={taken.room}
      taken={taken.nickname}
      busy={joining !== null}
      error={taken.error}
      onJoin={(nickname) => void join(taken.room, nickname)}
      onClose={() => {
        setTaken(null)
        onCancel?.()
      }}
    />
  )
  return { join, joining, question }
}
