import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import type { PersonView, RoomView } from '../live/index.js'
import { fakeDeps, fakeGame, fakeView } from '../test/fakeRoom'
import { lobbyPlaces } from './lobbyPlaces'
import { UiContext } from './version'
import type { UiVersion } from './version'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const ids = ['fox', 'owl', 'cat']
const people: PersonView[] = ['Fox', 'Owl', 'Cat'].map((nickname, i) => ({
  id: ids[i],
  nickname,
  status: 'seated',
  isHost: i === 0,
  away: false,
}))

function room(game: RoomView['game'], me = 'fox'): RoomView {
  const you = people.find((p) => p.id === me)!
  return fakeView({
    version: 3,
    room: {
      people,
      hostId: 'fox',
      gameNumber: 2,
      seatNames: Object.fromEntries(people.map((p) => [p.id, p.nickname])),
    },
    you: { id: you.id, nickname: you.nickname, status: you.status },
    game,
  })
}

function setup(ui: UiVersion = 'v2') {
  const t = fakeDeps('tok')
  t.fetchImpl.mockImplementation(async () => json({ version: 4 }))
  render(
    <UiContext value={ui}>
      <App connect={t.connect} />
    </UiContext>,
  )
  return t
}

const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) })
const sent = (t: ReturnType<typeof setup>) =>
  t.fetchImpl.mock.calls
    .filter(([url]) => String(url) === '/api/action')
    .map(([, init]) => JSON.parse(String(init!.body)))

test('without the flag the current screens show', () => {
  const t = setup('v1')
  act(() => t.room.push(room(null)))
  expect(screen.getByRole('heading', { name: 'Lobby' })).toBeInTheDocument()
  expect(document.querySelector('.lobby-round')).toBeNull()
  act(() => t.room.push({ ...room(fakeGame(ids, 'fox')), version: 4 }))
  expect(document.querySelector('.turn-pill')).toBeInTheDocument()
  expect(document.querySelector('.status-title')).toBeNull()
})

test('the lobby seats everyone round the table, with the free seats marked', () => {
  const t = setup()
  act(() => t.room.push(room(null, 'owl')))
  expect(screen.getByRole('heading', { name: 'Lobby: 3 of 6 are here' })).toBeInTheDocument()
  const rows = within(screen.getByRole('list', { name: 'Seated' })).getAllByRole('listitem')
  expect(rows.map((row) => row.textContent)).toEqual(['Foxhost', 'Owlyou', 'Cat'])
  // Cat plays after Owl, so sits on Owl's left.
  expect(rows.map((row) => row.style.getPropertyValue('--place'))).toEqual([
    'right-up',
    'you',
    'left-up',
  ])
  expect(document.querySelectorAll('.lobby-empty')).toHaveLength(3)
  expect(screen.getByText('Waiting for Fox to start.')).toBeInTheDocument()
})

test('the lobby seats kitties round the table for the host to add and remove', async () => {
  const user = userEvent.setup()
  const t = setup()
  const view = room(null)
  const yoda: PersonView = {
    id: 'yoda',
    nickname: 'Yoda',
    status: 'seated',
    isHost: false,
    away: false,
    kitty: true,
  }
  act(() => t.room.push({ ...view, room: { ...view.room, people: [...people, yoda] } }))
  await user.click(screen.getByRole('button', { name: 'Remove Yoda' }))
  await screen.findByRole('button', { name: 'Add kitty' })
  act(() => t.room.push({ ...view, version: 4 }))
  await user.click(screen.getByRole('button', { name: 'Add kitty' }))
  const kitty = t.fetchImpl.mock.calls.filter(([url]) => String(url) === '/api/kitty')
  expect(kitty.map(([, init]) => JSON.parse(String(init!.body)))).toEqual([
    { remove: 'yoda' },
    { add: true },
  ])
})

test('the lobby spreads any number of others evenly', () => {
  for (const n of [0, 1, 2, 3, 4, 5]) {
    const places = lobbyPlaces(n)
    expect(new Set(places).size).toBe(n)
  }
})

test('whose turn it is shows once, large, with the time under it', () => {
  const t = setup()
  act(() => t.room.push(room(fakeGame(ids, 'owl'), 'owl')))
  expect(screen.getAllByText('Fox’s turn')).toHaveLength(1)
  expect(screen.getByRole('heading', { name: 'Fox’s turn' })).toBeInTheDocument()
  expect(screen.getAllByRole('timer')).toHaveLength(1)
  expect(document.querySelector('.turn-pill')).toBeNull()
})

test('a card that hits someone asks who, and the players are the buttons', async () => {
  const t = setup()
  const user = userEvent.setup()
  const game = fakeGame([...ids, 'elk'], 'fox')
  game.seats[1].shielded = true
  act(() => t.room.push(room(game)))
  await user.click(card('Burgle'))
  expect(screen.getByRole('heading', { name: 'Burgle who?' })).toBeInTheDocument()
  const targets = [...document.querySelectorAll<HTMLElement>('.seat-target')]
  expect(targets.map((b) => b.dataset.targetId)).toEqual(['cat', 'elk'])
  expect(targets[0]).toHaveFocus()
  expect(targets[0]).toHaveAccessibleDescription('Burgle who?')
  expect(document.querySelector('[data-seat-id="owl"]')).toHaveAttribute('data-aim', 'no')
  await user.keyboard('{Escape}')
  expect(document.querySelector('.seat-target')).toBeNull()
  expect(card('Burgle')).toHaveFocus()
  expect(sent(t)).toEqual([])

  await user.click(card('Burn'))
  await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
  expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c4', target: 'cat' } }])
})

test('a card that takes two players asks for each in turn', async () => {
  const t = setup()
  const user = userEvent.setup()
  act(() => t.room.push(room(fakeGame(ids, 'fox', { hand: [{ id: 'c1', kind: 'full-combo' }] }))))
  await user.click(card('Full Combo'))
  expect(screen.getByRole('heading', { name: 'Take from who?' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Owl, 7 cards' }))
  expect(screen.getByRole('heading', { name: 'Discard from who?' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
  expect(sent(t)).toEqual([
    { action: { type: 'play', cardId: 'c1', target: 'owl', secondTarget: 'cat' } },
  ])
})
