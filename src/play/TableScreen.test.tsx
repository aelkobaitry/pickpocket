import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import type { PersonView, RoomView, Status } from '../live/index.js'
import { fakeDeps, fakeGame, fakeView } from '../test/fakeRoom'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const NAMES = ['Fox', 'Owl', 'Cat', 'Elk']

function person(nickname: string, status: Status = 'seated'): PersonView {
  return { id: nickname.toLowerCase(), nickname, status, isHost: false, away: false }
}

function room(
  me: string,
  game: RoomView['game'],
  people = NAMES.slice(0, 3).map((n) => person(n)),
) {
  const you = people.find((p) => p.nickname === me)!
  return fakeView({
    version: 3,
    room: {
      people: people.map((p) => ({ ...p, isHost: p.id === 'fox' })),
      hostId: 'fox',
      gameNumber: 2,
      seatNames: Object.fromEntries(
        people.filter((p) => p.status !== 'waiting').map((p) => [p.id, p.nickname]),
      ),
    },
    you: { id: you.id, nickname: you.nickname, status: you.status },
    game,
  })
}

function setup(routes: Record<string, () => Promise<Response>> = {}) {
  const t = fakeDeps('tok')
  t.fetchImpl.mockImplementation(async (input) => {
    const route = routes[String(input).replace('/api/', '')]
    return route ? route() : json({ error: 'server-error' }, 500)
  })
  render(<App connect={t.connect} />)
  return t
}

test('a seated player sees the table with whose turn it is, the others and their hand', () => {
  const t = setup()
  act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl')), 'SUBSCRIBED'))
  expect(screen.getByText('Fox’s turn')).toBeInTheDocument()
  expect(screen.getByText('Game 2')).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Cat, 7 cards' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Fox, 8 cards, Their turn, Host' })).toBeInTheDocument()
  expect(
    within(screen.getByRole('group', { name: 'Your hand' })).getAllByRole('button'),
  ).toHaveLength(7)
  // Connected is the normal state, so it takes no room on the table.
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('trouble with the connection shows on the table', () => {
  const t = setup()
  act(() =>
    t.room.push(
      room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl')),
      'SUBSCRIBED',
      new TypeError('x'),
    ),
  )
  expect(screen.getByRole('status')).toHaveTextContent('Can’t reach the table')
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

test('a player who left is marked on the table', () => {
  const t = setup()
  const people = [person('Fox'), person('Owl'), person('Cat', 'left')]
  const game = fakeGame(['fox', 'owl', 'cat'], 'owl')
  game.seats[2].away = true
  act(() => t.room.push(room('Owl', game, people)))
  expect(screen.getByRole('group', { name: 'Cat, 7 cards, Left' })).toBeInTheDocument()
})

test('leaving mid-game asks first, and Stay keeps you at the table', async () => {
  const t = setup({ leave: async () => json({ version: 4 }) })
  const user = userEvent.setup()
  act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
  await user.click(screen.getByRole('button', { name: 'Leave' }))
  expect(
    screen.getByRole('group', { name: 'Leave the game? A bot plays your seat.' }),
  ).toBeInTheDocument()
  expect(t.fetchImpl).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Stay' }))
  expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Leave' }))
  await user.click(screen.getByRole('button', { name: 'Leave game' }))
  expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/leave')
  expect(await screen.findByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
})

test('the leave question starts on Stay, and Escape closes it', async () => {
  const t = setup({ leave: async () => json({ version: 4 }) })
  const user = userEvent.setup()
  act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
  await user.click(screen.getByRole('button', { name: 'Leave' }))
  expect(screen.getByRole('button', { name: 'Stay' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(
    screen.queryByRole('group', { name: 'Leave the game? A bot plays your seat.' }),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Leave' })).toHaveFocus()
  expect(t.fetchImpl).not.toHaveBeenCalled()
})

test('a failed leave says so and can be tried again', async () => {
  const t = setup({ leave: async () => json({ error: 'busy' }, 503) })
  const user = userEvent.setup()
  act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
  await user.click(screen.getByRole('button', { name: 'Leave' }))
  await user.click(screen.getByRole('button', { name: 'Leave game' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Try leaving again')
  expect(screen.getByRole('button', { name: 'Leave game' })).toBeEnabled()
})

test('someone waiting sees the table from the first seat, with no hand', () => {
  const t = setup()
  const people = [...NAMES.slice(0, 3).map((n) => person(n)), person('Elk', 'waiting')]
  act(() => t.room.push(room('Elk', fakeGame(['fox', 'owl', 'cat'], null), people)))
  expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  expect(screen.getAllByRole('group')).toHaveLength(3)
  expect(screen.getByText('A game is on. You’re in for the next one.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument()
})
