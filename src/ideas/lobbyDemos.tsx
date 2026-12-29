import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { createApi, createTokenStore } from '../live/index.js'
import type { PersonView, RoomView } from '../live/index.js'
import { Lobby } from '../lobby/Lobby.tsx'
import { PREVIEW_NOW, PREVIEW_ROOM } from '../preview/previewGame.ts'
import { RoomContext } from '../room/context.ts'
import { quietChat } from './chat.ts'
import { DealtTable } from './table.tsx'
import { $, $$, EASE, SPRING, at, finger, isNew, tap } from './tools.ts'

const person = (id: string, nickname: string, kitty = false): PersonView => ({
  id,
  nickname,
  status: 'seated',
  isHost: id === 'p1',
  away: false,
  ...(kitty ? { kitty: true as const } : {}),
})

function Room({ people }: { people: PersonView[] }) {
  const [chat] = useState(() => quietChat())
  const handle = useMemo(() => {
    const view: RoomView = {
      version: people.length,
      serverNow: PREVIEW_NOW,
      room: {
        ...PREVIEW_ROOM,
        name: 'Wren’s room',
        people,
        hostId: 'p1',
        gameNumber: 0,
        seatNames: null,
      },
      you: { id: 'p1', nickname: 'Wren', status: 'seated' },
      game: null,
    }
    return {
      view,
      status: 'SUBSCRIBED' as const,
      connection: 'live' as const,
      error: null,
      serverNow: () => PREVIEW_NOW,
      retry() {},
      api: createApi({ token: () => null, fetchImpl: () => new Promise<Response>(() => {}) }),
      chat,
      tokens: createTokenStore(null, null),
    }
  }, [people, chat])
  return (
    <RoomContext value={handle}>
      <Lobby view={handle.view} you={handle.view.you} />
    </RoomContext>
  )
}

const FOUR = [
  person('p1', 'Wren'),
  person('p2', 'Magpie'),
  person('p3', 'Fox'),
  person('p4', 'Raven'),
]

export function DealDemo() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    tap(500, () => $('.lobby-actions .button-primary'))
    at(1000, () => setOn(true))
  }, [])
  return on ? <DealtTable /> : <Room people={FOUR} />
}

// 11. Buttons under a finger. A script can't make a button :active, so today's rule is copied here.
export function PressDemo() {
  useEffect(() => {
    const hold = (ms: number, find: () => HTMLElement | null, forMs: number) => {
      finger(ms, find, forMs)
      at(ms, () => {
        const el = find()!
        if (!isNew) {
          el.style.translate = '0 1px'
          setTimeout(() => el.style.removeProperty('translate'), forMs)
          return
        }
        const down = { transform: 'translateY(2px) scale(0.955)', filter: 'brightness(0.78)' }
        const up = { transform: 'none', filter: 'brightness(1)' }
        const sink = el.animate([up, down], { duration: 80, easing: 'ease-out', fill: 'both' })
        setTimeout(() => {
          sink.cancel()
          el.animate([down, up], { duration: 240, easing: SPRING })
        }, forMs)
      })
    }
    hold(500, () => $('.lobby-actions .lobby-add'), 170)
    hold(1250, () => $('.lobby-actions .lobby-add'), 170)
    hold(2100, () => $('.lobby-actions .button-primary'), 200)
  }, [])
  return <Room people={FOUR} />
}

// 12. Someone sits down.
export function SitDemo() {
  const [people, setPeople] = useState(FOUR.slice(0, 2))
  useEffect(() => {
    at(600, () => setPeople(FOUR.slice(0, 3)))
    at(1900, () => setPeople([...FOUR.slice(0, 3), person('k1', 'Patchie', true)]))
  }, [])
  useLayoutEffect(() => {
    if (!isNew || people.length < 3) return
    const seat = $$('.lobby-seats > li:not(.lobby-empty)').at(-1)!
    $$('.lobby-fan > .card', seat).forEach((card, i) => {
      card.animate(
        [
          { opacity: 0, rotate: '0deg', translate: '0 -46px' },
          { offset: 0.3, opacity: 1 },
          {},
        ],
        { duration: 420, delay: i * 70, easing: EASE, fill: 'backwards' },
      )
    })
    for (const el of $$('.lobby-name, .tag, .seat-remove', seat)) {
      el.animate([{ opacity: 0, transform: 'translateY(6px)' }, {}], {
        duration: 300,
        delay: 240,
        easing: EASE,
        fill: 'backwards',
      })
    }
  }, [people])
  return <Room people={people} />
}

// 13. The link is on the clipboard.
export function CopyDemo() {
  useEffect(() => {
    const copy = () => $('.lobby-room-code > .button')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } })
    if (isNew) {
      // As wide from the start as its longest words, so it doesn't jump.
      at(-1200, () => {
        const el = copy()!
        const was = el.textContent
        el.textContent = 'Link copied'
        const wide = el.offsetWidth + 24
        el.textContent = was
        Object.assign(el.style, {
          minWidth: `${wide}px`,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '7px',
        })
      })
    }
    tap(700, copy)
    if (!isNew) return
    at(760, () => {
      const el = copy()!
      const tick = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      tick.setAttribute('viewBox', '0 0 20 20')
      tick.classList.add('idea-tick')
      tick.innerHTML = '<path pathLength="1" stroke-dasharray="1" d="M3.5 10.5 8 15 16.5 5.5"/>'
      el.append(tick)
      tick.firstElementChild!.animate(
        [{ strokeDashoffset: '1' }, { strokeDashoffset: '0' }],
        { duration: 260, delay: 60, easing: EASE, fill: 'both' },
      )
      el.animate(
        [
          { transform: 'none', filter: 'brightness(1)' },
          { offset: 0.4, transform: 'scale(1.06)', filter: 'brightness(1.35)' },
          { transform: 'none', filter: 'brightness(1)' },
        ],
        { duration: 360, easing: 'ease-out' },
      )
    })
  }, [])
  return <Room people={FOUR.slice(0, 2)} />
}
