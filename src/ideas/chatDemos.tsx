import { useEffect, useState } from 'react'
import { ApiError } from '../live/index.js'
import type { ChatMessage } from '../live/index.js'
import { PREVIEW_NOW, previewGame, previewSaid } from '../preview/previewGame.ts'
import { quietChat } from './chat.ts'
import type { DrivenChat } from './chat.ts'
import { Show } from './table.tsx'
import { $, $$, EASE, at, finger, isNew, make, press, tap } from './tools.ts'

const YOU = 'p0'

function Talk({ chat }: { chat: DrivenChat }) {
  const [{ game, names }] = useState(() => {
    const made = previewGame(6, { chat: true })
    const phase = { kind: 'play' as const, deadline: PREVIEW_NOW + 41_000 }
    return { ...made, game: { ...made.game, phase } }
  })
  return <Show game={game} names={names} chat={chat} />
}

const open = () => at(-700, () => press($('.chat-button')))

function type(chat: DrivenChat, from: number, text: string, each = 75) {
  for (let i = 1; i <= text.length; i++) at(from + i * each, () => chat.write(text.slice(0, i)))
}

const send = () => $('.chat-write > button')

// The list and the box glide up by what a new line takes.
function glide(before: number) {
  const list = $('.chat-lines')!
  const by = list.scrollHeight - before
  const timing = { duration: 220, easing: EASE }
  list.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], timing)
  $$('.chat-lines > li')
    .at(-1)!
    .animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 })
}

// 7. Your message, while the server is still taking it.
export function SendDemo() {
  const [chat] = useState(() =>
    quietChat(previewSaid('game').slice(0, 5), (text, chat) => {
      if (!isNew) {
        setTimeout(() => chat.add(YOU, 'Wren', text), 600)
        return
      }
      chat.add(YOU, 'Wren', text)
      requestAnimationFrame(() => {
        const mine = $$('.chat-said[data-mine]').at(-1)!
        mine.style.opacity = '0.55'
        setTimeout(() => {
          mine.style.removeProperty('opacity')
          mine.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 160 })
        }, 600)
      })
    }),
  )
  useEffect(() => {
    open()
    type(chat, 200, 'you owe me a card')
    tap(1800, send)
  }, [chat])
  return <Talk chat={chat} />
}

// 8. The box opens out of its button.
export function OpenDemo() {
  const [chat] = useState(() => quietChat(previewSaid('game')))
  useEffect(() => {
    let from = ''
    finger(500, () => $('.chat-button'))
    at(500, () => {
      const button = $('.chat-button')!.getBoundingClientRect()
      press($('.chat-button'))
      if (!isNew) return
      requestAnimationFrame(() => {
        const box = $('.chat')!
        const r = box.getBoundingClientRect()
        from = `inset(${button.top - r.top}px ${r.right - button.right}px ${r.bottom - button.bottom}px ${button.left - r.left}px)`
        box.animate(
          [
            { clipPath: from },
            { offset: 0.85, clipPath: 'inset(0px 0px 0px 0px)' },
            { clipPath: 'inset(-40px -40px -40px -40px)' },
          ],
          { duration: 260, easing: EASE },
        )
        for (const el of [$('.chat-scroll')!, $('.chat-write')!]) {
          el.animate(
            [
              { opacity: 0, transform: 'translateY(10px)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: 200, delay: 60, easing: EASE, fill: 'backwards' },
          )
        }
      })
    })
    // A press on the table closes it.
    finger(2200, () => $('[data-pile="discard"]'))
    at(2200, () => {
      const box = $('.chat')!
      const at = box.getBoundingClientRect()
      const ghost = isNew ? (box.cloneNode(true) as HTMLElement) : null
      const frame = box.parentElement!
      press($('[data-pile="draw"]'))
      if (!ghost) return
      Object.assign(ghost.style, {
        top: `${at.top}px`,
        height: `${at.height}px`,
        boxSizing: 'border-box',
      })
      frame.append(ghost)
      $('.chat-scroll', ghost)!.style.height = `${$('.chat-scroll', ghost)!.offsetHeight}px`
      ghost.animate([{ clipPath: 'inset(0px)' }, { clipPath: from }], {
        duration: 170,
        easing: 'cubic-bezier(0.5, 0, 0.7, 0.4)',
        fill: 'both',
      }).onfinish = () => ghost.remove()
    })
  }, [])
  return <Talk chat={chat} />
}

// 9. New messages in the open box.
export function LinesDemo() {
  const [chat] = useState(() => quietChat(previewSaid('game')))
  useEffect(() => {
    open()
    const say = (ms: number, by: string, name: string, text: string) =>
      at(ms, () => {
        const before = $('.chat-lines')!.scrollHeight
        chat.add(by, name, text)
        if (isNew) requestAnimationFrame(() => glide(before))
      })
    say(500, 'p2', 'Fox', 'who has the shield?')
    say(1500, 'p3', 'Raven', 'not telling')
    say(2400, 'p5', 'Badger', 'it’s Raven, look at the table, it’s right in front of you')
  }, [chat])
  return <Talk chat={chat} />
}

const WAIT = 3200

// 10. Sending too fast.
export function FastDemo() {
  const spam: ChatMessage[] = ['gg', 'gg', 'ha', 'haha', 'come on'].map((text, i) => ({
    n: 7 + i,
    by: YOU,
    name: 'Wren',
    game: 1,
    line: 5,
    text,
  }))
  const [chat] = useState(() =>
    quietChat([...previewSaid('game').slice(0, 5), ...spam], (text, chat) => {
      setTimeout(() => {
        chat.push({ error: new ApiError(429, 'too-fast'), draft: text })
        if (isNew) requestAnimationFrame(() => cool(chat))
      }, 350)
    }),
  )
  useEffect(() => {
    open()
    type(chat, 200, 'hurry up')
    tap(1200, send)
  }, [chat])
  return <Talk chat={chat} />
}

function cool(chat: DrivenChat) {
  const button = send()!
  $('.chat-write > input')!.animate(
    [0, -5, 5, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
    { duration: 300, easing: 'ease-out' },
  )
  button.classList.add('idea-send', 'idea-cooling')
  const word = document.createElement('span')
  word.textContent = 'Send'
  button.textContent = ''
  const fill = make('idea-fill', button, 'i')
  button.append(word)
  fill.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], {
    duration: WAIT,
    easing: 'linear',
    fill: 'both',
  }).onfinish = () => {
    button.classList.remove('idea-cooling')
    fill.remove()
    const error = $('.chat-error')
    const gone = error?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'both' })
    if (gone) gone.onfinish = () => chat.push({ error: null })
  }
}
