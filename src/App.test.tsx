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

test('shows the game name and the connection state from the live room', () => {
  const { room, connect } = fakeDeps()
  render(<App connect={connect} />)
  expect(screen.getByRole('heading', { name: 'Pickpocket' })).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Connecting')
  expect(screen.getByText('Checking who’s here…')).toBeInTheDocument()
  act(() => room.push(fakeView(), 'SUBSCRIBED'))
  expect(screen.getByRole('status')).toHaveTextContent('Connected')
})

describe('join screen', () => {
  test('a kitty at the table has a cat by its name', () => {
    const { room, connect } = fakeDeps()
    render(<App connect={connect} />)
    act(() => room.push(withPeople([person('Fox'), person('Cleo', { kitty: true })])))
    const rows = within(screen.getByRole('list', { name: 'Seated' })).getAllByRole('listitem')
    expect(within(rows[0]).queryByRole('img')).not.toBeInTheDocument()
    expect(within(rows[1]).getByRole('img', { name: 'Kitty' })).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('Cleo')
  })

  test('shows who is at the table, how many watch, and offers a seat', () => {
    const { room, connect } = fakeDeps()
    render(<App connect={connect} />)
    act(() =>
      room.push(
        withPeople([
          person('Fox', { isHost: true }),
          person('Owl', { away: true }),
          person('Cat', { status: 'watching' }),
        ]),
      ),
    )
    const seated = screen.getByRole('list', { name: 'Seated' })
    expect(seated).toHaveTextContent('FoxhostOwlaway')
    expect(seated).not.toHaveTextContent('Cat')
    expect(screen.getByText('2 of 6 seats taken · 1 watching')).toBeInTheDocument()
    // Only a game that is on is news, and the button alone offers the seat.
    expect(screen.queryByText('A game is on.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take a seat' })).toBeEnabled()
  })

  test('an empty table', () => {
    const { room, connect } = fakeDeps()
    render(<App connect={connect} />)
    act(() => room.push(fakeView()))
    expect(screen.getByText('Nobody has sat down yet.')).toBeInTheDocument()
    expect(screen.getByText('0 of 6 seats taken · nobody watching')).toBeInTheDocument()
  })

  test('with a game on, joining waits for the next game', () => {
    const { room, connect } = fakeDeps()
    render(<App connect={connect} />)
    const game = { phase: { kind: 'play', deadline: 1 } } as RoomView['game']
    act(() => room.push(withPeople([person('Fox'), person('Owl', { status: 'left' })], { game })))
    expect(screen.getByRole('list', { name: 'Playing' })).toHaveTextContent('FoxOwlleft')
    expect(screen.getByText('A game is on.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Join the next game' })).toBeInTheDocument()
  })

  test('with 6 seated, joining watches', () => {
    const { room, connect } = fakeDeps()
    render(<App connect={connect} />)
    const six = Array.from({ length: 6 }, (_, i) => person(`P${i}`))
    act(() => room.push(withPeople(six)))
    expect(screen.getByRole('button', { name: 'Watch' })).toBeInTheDocument()
    expect(screen.getByText(/All 6 seats are taken/)).toBeInTheDocument()
  })

  test('fills in the last nickname', () => {
    const { tokens, connect } = fakeDeps()
    tokens.setNickname('Fox')
    render(<App connect={connect} />)
    expect(screen.getByRole('textbox', { name: 'Your nickname' })).toHaveValue('Fox')
  })

  test('checks the nickname before sending it', async () => {
    const t = fakeDeps()
    const user = userEvent.setup()
    render(<App connect={t.connect} />)
    const box = screen.getByRole('textbox', { name: 'Your nickname' })
    await user.click(screen.getByRole('button', { name: 'Take a seat' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Type a nickname first.')
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(box).toHaveFocus()
    await user.type(box, 'x'.repeat(17))
    await user.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('at most 16 characters')
    expect(t.fetchImpl).not.toHaveBeenCalled()
  })

  test('joins on Enter, saves the token and nickname, and leaves the join screen', async () => {
    const t = fakeDeps()
    const user = userEvent.setup()
    let answer!: (response: Response) => void
    serve(t, {
      join: () => new Promise((resolve) => (answer = resolve)),
      leave: async () => json({ version: 4 }),
    })
    render(<App connect={t.connect} />)
    await user.type(screen.getByRole('textbox', { name: 'Your nickname' }), '  Fox {Enter}')
    expect(screen.getByRole('button', { name: 'Joining…' })).toBeDisabled()
    const [, init] = t.fetchImpl.mock.calls[0]
    expect(JSON.parse(String(init?.body))).toEqual({ nickname: 'Fox' })

    await act(async () =>
      answer(json({ token: 'tok', you: { id: 'fox', status: 'seated' }, version: 2 })),
    )
    expect(t.tokens.set).toHaveBeenCalledWith('tok')
    expect(t.tokens.setNickname).toHaveBeenCalledWith('Fox')
    expect(t.room.refresh).toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Finding your seat…' })).toBeInTheDocument()

    act(() =>
      t.room.push(
        withPeople([person('Fox')], {
          version: 2,
          you: { id: 'fox', nickname: 'Fox', status: 'seated' },
        }),
      ),
    )
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(screen.getByText('You’re seated as Fox.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(t.tokens.get()).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Your nickname' })).toHaveValue('Fox')
  })

  test.each([
    [409, 'nickname-taken', 'Someone here is already called Fox. Pick another nickname.'],
    [400, 'bad-nickname', 'That nickname can’t be used.'],
    [409, 'room-full', 'The room is full right now.'],
    [503, 'busy', 'The table is busy. Try again in a moment.'],
  ])('a %i %s answer is shown in plain words', async (status, code, text) => {
    const t = fakeDeps()
    const user = userEvent.setup()
    serve(t, { join: async () => json({ error: code }, status) })
    render(<App connect={t.connect} />)
    await user.type(screen.getByRole('textbox', { name: 'Your nickname' }), 'Fox{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(screen.getByRole('button', { name: 'Take a seat' })).toBeEnabled()
    expect(t.tokens.get()).toBeNull()
  })

  test('a join that cannot reach the server says so', async () => {
    const t = fakeDeps()
    const user = userEvent.setup()
    t.fetchImpl.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<App connect={t.connect} />)
    await user.type(screen.getByRole('textbox', { name: 'Your nickname' }), 'Fox{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Can’t reach the table.')
  })
})

describe('reconnecting', () => {
  test('a saved token skips the join screen once the view knows it', () => {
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

  test('a token the server no longer knows is cleared and the join screen returns', async () => {
    const t = fakeDeps('old')
    t.tokens.setNickname('Fox')
    serve(t, { view: async () => json({ error: 'unknown-token' }, 401) })
    render(<App connect={t.connect} />)
    await act(() => t.deps.api.view().catch(() => {}))
    expect(t.tokens.clear).toHaveBeenCalledWith('old')
    expect(t.room.refresh).toHaveBeenCalled()
    expect(screen.getByRole('textbox', { name: 'Your nickname' })).toHaveValue('Fox')
  })

  test('leaving with a token the server already forgot still returns to the join screen', async () => {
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
    const t = fakeDeps()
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
    const t = fakeDeps()
    render(<App connect={t.connect} />)
    act(() => t.room.push(null, 'off', new ApiError(503, 'busy')))
    expect(screen.getByRole('status')).toHaveTextContent('The table is busy right now.')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })

  test('a 401 is not trouble: the view is refetched without the token', () => {
    const t = fakeDeps()
    render(<App connect={t.connect} />)
    act(() => t.room.push(null, 'off', new ApiError(401, 'unknown-token')))
    expect(screen.getByRole('status')).toHaveTextContent('Connecting')
  })
})
