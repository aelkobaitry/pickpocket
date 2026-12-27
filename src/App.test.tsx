import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { ApiError } from './live/index.js'
import type { PersonView, RoomView } from './live/index.js'
import { fakeDeps, fakeGame, fakeView } from './test/fakeRoom'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function person(nickname: string, extra: Partial<PersonView> = {}): PersonView {
  return {
    id: nickname.toLowerCase(),
    nickname,
    status: 'seated',
    isHost: false,
    away: false,
    ...extra,
  }
}

function withPeople(people: PersonView[], extra: Partial<RoomView> = {}): RoomView {
  return fakeView({ room: { ...fakeView().room, people }, ...extra })
}

function serve(t: ReturnType<typeof fakeDeps>, routes: Record<string, () => Promise<Response>>) {
  t.fetchImpl.mockImplementation(async (input) => {
    const path = String(input).replace('/api/', '')
    const route = routes[path]
    return route ? route() : json({ error: 'server-error' }, 500)
  })
}

test('without a token the room list shows, and nothing follows a room', async () => {
  const t = fakeDeps()
  serve(t, { rooms: async () => json({ rooms: [], full: false }) })
  render(<App connect={t.connect} />)
  expect(screen.getByRole('heading', { name: 'Pickpocket' })).toBeInTheDocument()
  expect(await screen.findByRole('heading', { name: 'No public rooms yet' })).toBeInTheDocument()
  expect(t.room.start).not.toHaveBeenCalled()
})

test('creating a room goes to its lobby, and leaving comes back to the list', async () => {
  const t = fakeDeps()
  const user = userEvent.setup()
  serve(t, {
    rooms: async () => json({ rooms: [], full: false }),
    create: async () => json({ token: 'tok', you: { id: 'fox', status: 'seated' }, version: 1 }),
    leave: async () => json({ version: 4 }),
  })
  render(<App connect={t.connect} />)
  await user.type(screen.getByRole('textbox', { name: 'Your nickname' }), 'Fox')
  await user.click(screen.getByRole('button', { name: 'Create room' }))
  const dialog = screen.getByRole('dialog', { name: 'Create a room' })
  await user.click(within(dialog).getByRole('button', { name: 'Create room' }))
  expect(await screen.findByRole('heading', { name: 'Finding your seat…' })).toBeInTheDocument()
  expect(t.tokens.get()).toBe('tok')
  expect(t.room.start).toHaveBeenCalledOnce()

  act(() =>
    t.room.push(
      withPeople([person('Fox')], { you: { id: 'fox', nickname: 'Fox', status: 'seated' } }),
    ),
  )
  expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Leave' }))
  expect(t.tokens.get()).toBeNull()
  expect(t.room.stop).toHaveBeenCalledOnce()
  expect(screen.getByRole('textbox', { name: 'Your nickname' })).toHaveValue('Fox')
  expect(await screen.findByRole('heading', { name: 'No public rooms yet' })).toBeInTheDocument()
})

describe('reconnecting', () => {
  test('a saved token skips the room list once the view knows it', () => {
    const t = fakeDeps('saved')
    render(<App connect={t.connect} />)
    expect(screen.getByRole('heading', { name: 'Finding your seat…' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    act(() =>
      t.room.push(
        withPeople([person('Fox', { status: 'seated' })], {
          you: { id: 'fox', nickname: 'Fox', status: 'seated' },
        }),
      ),
    )
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(screen.getByText('You’re seated as Fox.')).toBeInTheDocument()
  })

  test('a token the server no longer knows is cleared and the room list returns', async () => {
    const t = fakeDeps('old')
    t.tokens.setNickname('Fox')
    serve(t, { view: async () => json({ error: 'unknown-token' }, 401) })
    render(<App connect={t.connect} />)
    await act(() => t.deps.api.view().catch(() => {}))
    expect(t.tokens.clear).toHaveBeenCalledWith('old')
    expect(t.room.stop).toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'Your nickname' })).toHaveValue('Fox')
  })

  test('leaving with a token the server already forgot still returns to the room list', async () => {
    const t = fakeDeps('old')
    const user = userEvent.setup()
    serve(t, { leave: async () => json({ error: 'unknown-token' }, 401) })
    render(<App connect={t.connect} />)
    act(() => t.room.push(fakeView({ you: { id: 'fox', nickname: 'Fox', status: 'watching' } })))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
  })

  test('a failed leave says why and can be tried again', async () => {
    const t = fakeDeps('tok')
    const user = userEvent.setup()
    serve(t, { leave: async () => json({ error: 'busy' }, 503) })
    render(<App connect={t.connect} />)
    act(() => t.room.push(fakeView({ you: { id: 'fox', nickname: 'Fox', status: 'seated' } })))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The table is busy.')
    expect(screen.getByRole('button', { name: 'Leave' })).toBeEnabled()
    expect(t.tokens.get()).toBe('tok')
  })
})

describe('a finished game', () => {
  const over = () =>
    fakeGame(['fox', 'owl', 'cat'], null, {
      phase: { kind: 'over', winners: ['fox'], tie: false },
      finishOrder: [['owl'], ['cat']],
    })
  const elk = { id: 'elk', nickname: 'Elk', status: 'seated' as const }

  test('stays on the table while one of its players is still here', () => {
    const t = fakeDeps('tok')
    render(<App connect={t.connect} />)
    const people = [person('Fox', { status: 'left' }), person('Owl'), person('Elk')]
    act(() => t.room.push(withPeople(people, { you: elk, game: over() })))
    expect(screen.getByRole('heading', { name: 'Fox won the game.' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Lobby:/ })).not.toBeInTheDocument()
  })

  test('shows the lobby once all its players have gone', () => {
    const t = fakeDeps('tok')
    render(<App connect={t.connect} />)
    const people = [person('Owl', { status: 'left' }), person('Elk'), person('Yak')]
    act(() => t.room.push(withPeople(people, { you: elk, game: over() })))
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(screen.queryByText(/won the game/)).not.toBeInTheDocument()
  })

  test('a running game stays on the table even with all its players gone', () => {
    const t = fakeDeps('tok')
    render(<App connect={t.connect} />)
    const game = fakeGame(['fox', 'owl', 'cat'], null)
    const people = [person('Elk', { status: 'waiting' })]
    act(() => t.room.push(withPeople(people, { you: { ...elk, status: 'waiting' }, game })))
    expect(screen.queryByRole('heading', { name: /^Lobby:/ })).not.toBeInTheDocument()
    expect(screen.getByText('Game 0')).toBeInTheDocument()
  })
})

describe('server trouble', () => {
  test('an unreachable server shows a retry that refetches the view', async () => {
    const t = fakeDeps('tok')
    const user = userEvent.setup()
    render(<App connect={t.connect} />)
    act(() => t.room.push(null, 'off', new TypeError('Failed to fetch')))
    expect(screen.getByRole('status')).toHaveTextContent('Can’t reach the table.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(t.room.refresh).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Trying again…' })).toBeDisabled()
    act(() => t.room.push(null, 'off', new TypeError('Failed to fetch')))
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
    act(() => t.room.push(fakeView(), 'off'))
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Connected')
  })

  test('a busy server says so', () => {
    const t = fakeDeps('tok')
    render(<App connect={t.connect} />)
    act(() => t.room.push(null, 'off', new ApiError(503, 'busy')))
    expect(screen.getByRole('status')).toHaveTextContent('The table is busy right now.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
