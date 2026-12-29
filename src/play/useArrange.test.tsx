import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Card, PlayerView } from '../game/index.js'
import { RoomContext } from '../room/context'
import type { RoomHandle } from '../room/context'
import { fakeDeps, fakeGame } from '../test/fakeRoom'
import { useArrange } from './useArrange'

interface Sent {
  order: string[]
  answer(status?: number): void
}

function setup(start: PlayerView) {
  const { deps, fetchImpl } = fakeDeps('tok')
  const sent: Sent[] = []
  fetchImpl.mockImplementation(
    (_url, init) =>
      new Promise<Response>((resolve) => {
        const body = JSON.parse(String(init?.body)) as { action: { order: string[] } }
        sent.push({
          order: body.action.order,
          answer(status = 200) {
            const reply = status === 200 ? { version: 2 } : { error: 'bad-order' }
            resolve(new Response(JSON.stringify(reply), { status }))
          },
        })
      }),
  )
  const handle: RoomHandle = {
    view: null,
    status: 'off',
    connection: 'live',
    error: null,
    serverNow: () => Date.now(),
    retry() {},
    api: deps.api,
    chat: deps.chat,
    tokens: deps.tokens,
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RoomContext.Provider value={handle}>{children}</RoomContext.Provider>
  )
  const hook = renderHook(({ game }: { game: PlayerView }) => useArrange(game), {
    wrapper,
    initialProps: { game: start },
  })
  return { ...hook, sent, fetchImpl }
}

const ids = (hand: Card[] | null) => hand?.map((card) => card.id)
const withHand = (game: PlayerView, order: string[], extra: Card[] = []): PlayerView => ({
  ...game,
  hand: [...order.map((id) => game.hand!.find((c) => c.id === id)!), ...extra],
})

// Owl holds c1 to c7.
const GAME = fakeGame(['fox', 'owl', 'cat'], 'owl')
const START = ids(GAME.hand)!
const MOVED = ['c3', 'c1', 'c2', 'c4', 'c5', 'c6', 'c7']

test('shows your order at once, sends it, and lets the server lead once it shows the same', async () => {
  const { result, rerender, sent } = setup(GAME)
  expect(result.current.hand).toBe(GAME.hand)
  act(() => result.current.arrange(MOVED))
  expect(ids(result.current.hand)).toEqual(MOVED)
  expect(sent.map((s) => s.order)).toEqual([MOVED])

  // A view from before the change keeps your order on screen.
  rerender({ game: { ...GAME } })
  expect(ids(result.current.hand)).toEqual(MOVED)
  await act(async () => sent[0].answer())
  expect(ids(result.current.hand)).toEqual(MOVED)

  const caughtUp = withHand(GAME, MOVED)
  rerender({ game: caughtUp })
  expect(result.current.hand).toBe(caughtUp.hand)
  // Later views lead: a server order is shown as it comes.
  rerender({ game: GAME })
  expect(ids(result.current.hand)).toEqual(START)
})

test('a draw that lands while the order is on its way keeps your order, new card at the right end', async () => {
  const { result, rerender, sent } = setup(GAME)
  act(() => result.current.arrange(MOVED))
  const drawn = { id: 'c99', kind: 'burn' }
  // The server played c2 for you and dealt c99 before your order reached it.
  const raced = withHand(
    GAME,
    START.filter((id) => id !== 'c2'),
    [drawn],
  )
  rerender({ game: raced })
  const merged = ['c3', 'c1', 'c4', 'c5', 'c6', 'c7', 'c99']
  expect(ids(result.current.hand)).toEqual(merged)
  await act(async () => sent[0].answer())
  expect(ids(result.current.hand)).toEqual(merged)
  // The view from before the order landed still doesn't undo it.
  rerender({ game: { ...raced } })
  expect(ids(result.current.hand)).toEqual(merged)
  const settled = withHand(raced, merged)
  rerender({ game: settled })
  expect(result.current.hand).toBe(settled.hand)
  expect(sent).toHaveLength(1)
})

test('a refused order falls back to the server’s order', async () => {
  const { result, sent } = setup(GAME)
  act(() => result.current.arrange(MOVED))
  await act(async () => sent[0].answer(409))
  expect(ids(result.current.hand)).toEqual(START)
})

test('only the newest order goes out while one is on its way, one at a time', async () => {
  const { result, rerender, sent } = setup(GAME)
  const second = ['c7', 'c3', 'c1', 'c2', 'c4', 'c5', 'c6']
  const third = ['c2', 'c7', 'c3', 'c1', 'c4', 'c5', 'c6']
  act(() => result.current.arrange(MOVED))
  act(() => result.current.arrange(second))
  act(() => result.current.arrange(third))
  expect(sent).toHaveLength(1)
  expect(ids(result.current.hand)).toEqual(third)
  await act(async () => sent[0].answer())
  expect(sent.map((s) => s.order)).toEqual([MOVED, third])
  // The first order landing doesn't put it back on screen.
  rerender({ game: withHand(GAME, MOVED) })
  expect(ids(result.current.hand)).toEqual(third)
  await act(async () => sent[1].answer())
  rerender({ game: withHand(GAME, third) })
  expect(ids(result.current.hand)).toEqual(third)
  rerender({ game: GAME })
  expect(ids(result.current.hand)).toEqual(START)
})

test('the same order again sends nothing, and someone watching has no hand', () => {
  const { result, sent } = setup(GAME)
  act(() => result.current.arrange(START))
  expect(sent).toHaveLength(0)
  const watcher = setup(fakeGame(['fox', 'owl'], null))
  expect(watcher.result.current.hand).toBeNull()
  act(() => watcher.result.current.arrange(['c1']))
  expect(watcher.sent).toHaveLength(0)
})
