import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import type { PersonView, RoomView, Status } from '../live/index.js'
import { fakeDeps, fakeGame, fakeView } from '../test/fakeRoom'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const NAMES = ['Fox', 'Owl', 'Cat', 'Elk', 'Yak', 'Ram', 'Emu', 'Gnu']

function person(nickname: string, status: Status = 'seated', away = false): PersonView {
  return { id: nickname.toLowerCase(), nickname, status, isHost: false, away }
}

// The first seated person is the host unless hostId says otherwise.
function room(
  people: PersonView[],
  me: string,
  extra: { hostId?: string | null; version?: number; game?: RoomView['game'] } = {},
): RoomView {
  const hostId = extra.hostId === undefined ? (people[0]?.id ?? null) : extra.hostId
  const you = people.find((p) => p.nickname === me)!
  return fakeView({
    version: extra.version ?? 1,
    room: {
      ...fakeView().room,
      people: people.map((p) => ({ ...p, isHost: p.id === hostId })),
      hostId,
      gameNumber: extra.game ? 1 : 0,
    },
    you: { id: you.id, nickname: you.nickname, status: you.status },
    game: extra.game ?? null,
  })
}

const seated = (count: number) => NAMES.slice(0, count).map((n) => person(n))

function setup(routes: Record<string, () => Promise<Response>> = {}) {
  const t = fakeDeps('tok')
  t.fetchImpl.mockImplementation(async (input) => {
    const route = routes[String(input).replace('/api/', '')]
    return route ? route() : json({ error: 'server-error' }, 500)
  })
  render(<App connect={t.connect} />)
  return t
}

const startButton = () => screen.getByRole('button', { name: /^(Start the game|Starting…)$/ })

describe('lobby', () => {
  test('lists the seated players in order with the host, you and away marked', () => {
    const t = setup()
    act(() =>
      t.room.push(
        room(
          [
            person('Fox'),
            person('Owl', 'seated', true),
            person('Cat'),
            person('Elk', 'waiting'),
            person('Yak', 'watching'),
          ],
          'Cat',
        ),
      ),
    )
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(screen.getByText('You’re seated as Cat.')).toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Seated' })).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual(['Foxhost', 'Owlaway', 'Catyou'])
    expect(screen.getByText('3 of 6 seats taken · 1 waiting · 1 watching')).toBeInTheDocument()
  })

  test('seats everyone round the table, with the free seats marked', () => {
    const t = setup()
    act(() => t.room.push(room(seated(3), 'Owl')))
    expect(screen.getByRole('heading', { name: 'Lobby: 3 of 6 are here' })).toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Seated' })).getAllByRole('listitem')
    // Cat sat down after Owl, so sits on Owl's left, and Fox before, so on the right.
    expect(rows.map((row) => row.style.getPropertyValue('--place'))).toEqual([
      'right',
      'you',
      'left',
    ])
    expect(document.querySelectorAll('.lobby-empty')).toHaveLength(3)
  })

  test('fills up clockwise from the host, and nobody seated moves when someone joins', () => {
    const t = setup()
    const placesNow = () =>
      within(screen.getByRole('list', { name: 'Seated' }))
        .getAllByRole('listitem')
        .map((row) => row.style.getPropertyValue('--place'))
    const clockwise = ['you', 'left', 'left-up', 'up', 'right-up', 'right']
    let version = 0
    for (const [mine, me] of NAMES.slice(0, 6).entries()) {
      // What each sees from the moment they sit down, for the host (first) and every guest.
      const seen = [...clockwise.slice(6 - mine), ...clockwise.slice(0, 6 - mine)]
      for (let count = mine + 1; count <= 6; count++) {
        act(() => t.room.push(room(seated(count), me, { version: ++version })))
        expect(placesNow()).toEqual(seen.slice(0, count))
        expect(document.querySelectorAll('.lobby-empty')).toHaveLength(6 - count)
      }
    }
  })

  test('whoever sits down while you are here is dealt in, and nobody who was here before', () => {
    const t = setup()
    const dealt = () =>
      [...document.querySelectorAll('.lobby-seats > li[data-new] .lobby-name')].map(
        (name) => name.textContent,
      )
    act(() => t.room.push(room(seated(2), 'Owl', { version: 1 })))
    expect(dealt()).toEqual([])
    act(() => t.room.push(room(seated(3), 'Owl', { version: 2 })))
    expect(dealt()).toEqual(['Cat'])
  })

  test('when someone leaves, only those who sat down after them move, one place each', () => {
    const t = setup()
    const placeOf = (name: string) =>
      screen.getByText(name).closest('li')!.style.getPropertyValue('--place')
    act(() => t.room.push(room(seated(5), 'Fox')))
    expect(['Owl', 'Cat', 'Elk', 'Yak'].map(placeOf)).toEqual(['left', 'left-up', 'up', 'right-up'])
    const rest = seated(5).filter((p) => p.nickname !== 'Cat')
    act(() => t.room.push(room(rest, 'Fox', { version: 2 })))
    expect(['Owl', 'Elk', 'Yak'].map(placeOf)).toEqual(['left', 'left-up', 'up'])
  })

  test('the host alone sees Start disabled and why', () => {
    const t = setup()
    act(() => t.room.push(room(seated(1), 'Fox')))
    expect(startButton()).toBeDisabled()
    expect(startButton()).toHaveAccessibleDescription('Needs 2 players to start, 1 seated.')
    expect(screen.getByText(/You’re the host/)).toBeInTheDocument()
  })

  test('Start turns on when the second player sits down, and stays on up to 8', () => {
    const t = setup()
    act(() => t.room.push(room(seated(1), 'Fox')))
    act(() => t.room.push(room(seated(2), 'Fox', { version: 2 })))
    expect(startButton()).toBeEnabled()
    expect(screen.queryByText(/Needs 2 players/)).not.toBeInTheDocument()
    act(() => t.room.push(room(seated(8), 'Fox', { version: 3 })))
    expect(startButton()).toBeEnabled()
  })

  test('someone who is not the host sees who can start, and no Start button', () => {
    const t = setup()
    act(() => t.room.push(room([...seated(1), person('Owl', 'watching')], 'Owl')))
    expect(screen.getByText('Waiting for Fox to start.')).toBeInTheDocument()
    expect(screen.getByText('Needs 2 players to start, 1 seated.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start the game' })).not.toBeInTheDocument()
  })

  test('the start passes to the next player when the server moves the host', () => {
    const t = setup()
    act(() => t.room.push(room(seated(3), 'Owl')))
    expect(screen.getByText('Waiting for Fox to start.')).toBeInTheDocument()
    act(() => t.room.push(room(seated(2).slice(1), 'Owl', { version: 2 })))
    expect(screen.getByText('Needs 2 players to start, 1 seated.')).toBeInTheDocument()
    expect(startButton()).toBeDisabled()
    act(() =>
      t.room.push(room([...seated(3), person('Elk')], 'Owl', { hostId: 'owl', version: 3 })),
    )
    expect(startButton()).toBeEnabled()
  })

  test('a watcher waits like everyone else', () => {
    const t = setup()
    act(() => t.room.push(room([...seated(8), person('Ape', 'watching')], 'Ape')))
    expect(
      screen.getByText('You’re watching as Ape. You’ll get a seat if one frees up.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Waiting for Fox to start.')).toBeInTheDocument()
  })

  test('the cards are dealt when the game starts, not when the page opens on one', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 20, y: 30, width: 40, height: 56 }),
    )
    Element.prototype.animate = vi.fn(
      () => ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation,
    )
    try {
      const log = [{ at: 1, type: 'turn' as const, seat: 'fox', drew: true }]
      const game = room(seated(3), 'Owl', {
        version: 2,
        game: fakeGame(['fox', 'owl', 'cat'], 'owl', { log }),
      })
      const arriving = () => document.querySelectorAll('.hand > .card-arriving').length
      const t = setup()
      act(() => t.room.push(room(seated(3), 'Owl', { version: 1 })))
      act(() => t.room.push(game))
      expect(arriving()).toBe(7)
      cleanup()

      const reloaded = setup()
      act(() => reloaded.room.push(game))
      expect(screen.getByRole('group', { name: 'Your hand' })).toBeInTheDocument()
      expect(arriving()).toBe(0)
    } finally {
      vi.restoreAllMocks()
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })

  test('pressing Start sends it once, stays pressed until the game shows, then shows the game', async () => {
    let answer!: (response: Response) => void
    const t = setup({ start: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(3), 'Fox', { version: 4 })))
    await user.click(startButton())
    expect(startButton()).toHaveTextContent('Starting…')
    expect(startButton()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Leave' })).toBeDisabled()
    await user.click(startButton())
    expect(t.fetchImpl).toHaveBeenCalledOnce()
    expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/start')

    await act(async () => answer(json({ version: 5 })))
    expect(startButton()).toHaveTextContent('Starting…')
    expect(startButton()).toBeDisabled()

    const game = fakeGame(['fox', 'owl', 'cat'], 'fox')
    act(() => t.room.push(room(seated(3), 'Fox', { version: 5, game })))
    expect(screen.getByRole('group', { name: 'Your hand' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Lobby:/ })).not.toBeInTheDocument()
  })

  test.each([
    [403, 'not-host', 'Only the host can start the game.'],
    [409, 'not-enough-players', 'Needs 2 players to start. Someone may have just left.'],
    [409, 'game-running', 'A game has already started.'],
    [503, 'busy', 'The table is busy. Try starting again in a moment.'],
    [500, 'server-error', 'Something went wrong at the table. Try again.'],
  ])('a %i %s start is shown in plain words and can be tried again', async (status, code, text) => {
    const t = setup({ start: async () => json({ error: code }, status) })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(3), 'Fox')))
    await user.click(startButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(startButton()).toHaveTextContent('Start the game')
    expect(startButton()).toBeEnabled()
  })

  test('a start that cannot reach the server says so', async () => {
    const t = setup()
    t.fetchImpl.mockRejectedValue(new TypeError('Failed to fetch'))
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(3), 'Fox')))
    await user.click(startButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t start')
  })

  test('a start with a token the server forgot returns to the room list quietly', async () => {
    const t = setup({ start: async () => json({ error: 'unknown-token' }, 401) })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(3), 'Fox')))
    await user.click(startButton())
    expect(await screen.findByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
    expect(t.tokens.get()).toBeNull()
  })

  test('Leave sends a leave and returns to the room list', async () => {
    const t = setup({ leave: async () => json({ version: 2 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(3), 'Owl')))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/leave')
    expect(await screen.findByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
  })

  test('a failed leave clears an earlier start error and shows its own', async () => {
    const t = setup({
      start: async () => json({ error: 'not-host' }, 403),
      leave: async () => json({ error: 'busy' }, 503),
    })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(3), 'Fox')))
    await user.click(startButton())
    expect(await screen.findByRole('alert')).toHaveTextContent('Only the host')
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try leaving again')
    expect(screen.getByRole('button', { name: 'Leave' })).toBeEnabled()
    expect(t.tokens.get()).toBe('tok')
  })
})

describe('kitties', () => {
  const kitty = (nickname: string): PersonView => ({ ...person(nickname), kitty: true })
  const addButton = () => screen.getByRole('button', { name: 'Add kitty' })
  const bodies = (t: ReturnType<typeof setup>) =>
    t.fetchImpl.mock.calls.map(([url, init]) => [String(url), JSON.parse(String(init!.body))])

  test('the host adds one kitty per press, waiting for each to sit down', async () => {
    const t = setup({ kitty: async () => json({ version: 5 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(1), 'Fox', { version: 4 })))
    await user.click(addButton())
    expect(bodies(t)).toEqual([['/api/kitty', { add: true }]])
    expect(addButton()).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Enter}')
    expect(t.fetchImpl).toHaveBeenCalledOnce()
    act(() => t.room.push(room([...seated(1), kitty('Yoda')], 'Fox', { version: 5 })))
    expect(addButton()).not.toHaveAttribute('aria-disabled')
    expect(addButton()).toHaveFocus()
    expect(startButton()).toBeEnabled()
    const rows = within(screen.getByRole('list', { name: 'Seated' })).getAllByRole('listitem')
    expect(rows[1]).toHaveTextContent('Yodakitty')
  })

  test('the host removes the kitty whose button they press', async () => {
    const t = setup({ kitty: async () => json({ version: 2 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room([...seated(1), kitty('Yoda'), kitty('Cleo')], 'Fox')))
    await user.click(screen.getByRole('button', { name: 'Remove Cleo' }))
    expect(bodies(t)).toEqual([['/api/kitty', { remove: 'cleo' }]])
    expect(addButton()).toHaveFocus()
  })

  test('a full table takes no more, and only the host has the buttons', () => {
    const t = setup()
    const full = [...seated(2), ...['Yoda', 'Cleo', 'Skye', 'Leia'].map(kitty)]
    act(() => t.room.push(room(full, 'Fox')))
    expect(addButton()).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(5)
    act(() => t.room.push(room(full.slice(0, 4), 'Owl', { version: 2 })))
    expect(screen.queryByRole('button', { name: /kitty|^Remove / })).not.toBeInTheDocument()
    expect(screen.getAllByText('kitty')).toHaveLength(2)
  })

  test.each([
    [409, 'table-full', 'Every seat is taken, so there’s no room for a kitty.'],
    [409, 'no-kitty-left', 'Every kitty’s name is already in the room.'],
    [403, 'not-host', 'Only the host can add or remove a kitty.'],
    [503, 'busy', 'The table is busy. Try again in a moment.'],
  ])('a %i %s is shown in plain words', async (status, code, text) => {
    const t = setup({ kitty: async () => json({ error: code }, status) })
    const user = userEvent.setup()
    act(() => t.room.push(room(seated(2), 'Fox')))
    await user.click(addButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(addButton()).not.toHaveAttribute('aria-disabled')
  })
})

describe('public or private', () => {
  const pushed = (version: number, isPublic: boolean, me = 'Fox') => {
    const view = room(seated(2), me, { version })
    return { ...view, room: { ...view.room, isPublic } }
  }
  const half = (name: string) => screen.getByRole('button', { name })

  test('the host switches it, once per press, and it moves with the view', async () => {
    const t = setup({ host: async () => json({ version: 2 }) })
    const user = userEvent.setup()
    act(() => t.room.push(pushed(1, true)))
    expect(half('Public')).toHaveAttribute('aria-pressed', 'true')
    await user.click(half('Public'))
    expect(t.fetchImpl).not.toHaveBeenCalled()
    await user.click(half('Private'))
    await user.click(half('Private'))
    expect(t.fetchImpl).toHaveBeenCalledOnce()
    expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/host')
    expect(JSON.parse(String(t.fetchImpl.mock.calls[0][1]!.body))).toEqual({ isPublic: false })
    expect(half('Private')).toHaveAttribute('aria-disabled', 'true')
    act(() => t.room.push(pushed(2, false)))
    expect(half('Private')).toHaveAttribute('aria-pressed', 'true')
    expect(half('Private')).not.toHaveAttribute('aria-disabled')
  })

  test('a guest reads which it is and has no switch', () => {
    const t = setup()
    act(() => t.room.push(pushed(1, false, 'Owl')))
    expect(screen.getByText('Private room')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Who can find this room' })).not.toBeInTheDocument()
  })

  test.each([
    [403, 'not-host', 'Only the host can'],
    [503, 'busy', 'The table is busy. Try again in a moment.'],
  ])('a %i %s is shown in plain words', async (status, code, text) => {
    const t = setup({ host: async () => json({ error: code }, status) })
    const user = userEvent.setup()
    act(() => t.room.push(pushed(1, true)))
    await user.click(half('Private'))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(half('Private')).not.toHaveAttribute('aria-disabled')
  })
})

describe('while a game runs', () => {
  const ids = ['fox', 'owl', 'cat']

  test('a player in it sees the table instead of the lobby', () => {
    const t = setup()
    act(() => t.room.push(room(seated(3), 'Owl', { game: fakeGame(ids, 'owl') })))
    expect(screen.getByRole('group', { name: 'Your hand' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Lobby:/ })).not.toBeInTheDocument()
  })

  test('someone waiting sees the table and is in for the next one', () => {
    const t = setup()
    act(() =>
      t.room.push(
        room([...seated(3), person('Elk', 'waiting')], 'Elk', { game: fakeGame(ids, null) }),
      ),
    )
    expect(screen.getByText('A game is on. You’re in for the next one.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  })

  test('someone watching is told so, and can leave without being asked', async () => {
    const t = setup({ leave: async () => json({ version: 2 }) })
    const user = userEvent.setup()
    act(() =>
      t.room.push(
        room([...seated(8), person('Ape', 'watching')], 'Ape', {
          game: fakeGame(
            seated(8).map((p) => p.id),
            null,
          ),
        }),
      ),
    )
    expect(
      screen.getByText('You’re watching. You’ll get a seat if one frees up.'),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(await screen.findByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
  })

  test('a finished game stays on the table, with Back to lobby for the host', () => {
    const t = setup()
    const game = fakeGame(ids, 'fox', {
      phase: { kind: 'over', winners: ['fox'], tie: false },
      finishOrder: [['owl'], ['cat']],
    })
    act(() => t.room.push(room(seated(3), 'Fox', { game })))
    expect(screen.queryByRole('heading', { name: /^Lobby:/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'You won the game.' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to lobby' })).toBeEnabled()
  })

  test('a finished game only kitties are left from gives way to the lobby', () => {
    const t = setup()
    const game = fakeGame(ids, null, {
      phase: { kind: 'over', winners: ['fox'], tie: false },
      finishOrder: [['owl'], ['cat']],
    })
    const kitties = seated(3).map((p) => ({ ...p, kitty: true as const }))
    act(() => t.room.push(room([...kitties, person('Elk')], 'Elk', { hostId: 'elk', game })))
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
  })
})

describe('removing a player', () => {
  const ask = async (people: PersonView[], routes = {}) => {
    const t = setup({ host: async () => json({ version: 2 }), ...routes })
    const user = userEvent.setup()
    act(() => t.room.push(room(people, 'Fox')))
    await user.click(screen.getByRole('button', { name: 'Remove Cat' }))
    return { ...t, user, dialog: screen.getByRole('dialog', { name: 'Remove Cat?' }) }
  }

  test('asks first, then sends them away', async () => {
    const t = await ask([...seated(3), person('Elk', 'watching')])
    expect(t.dialog).toHaveAccessibleDescription(
      'Cat goes back to the room list and can’t rejoin this room. The next person watching gets the seat.',
    )
    expect(document.querySelector('main')).toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'Keep Cat' })).toHaveFocus()
    expect(t.fetchImpl).not.toHaveBeenCalled()
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Remove Cat' }))
    expect(JSON.parse(String(t.fetchImpl.mock.calls[0][1]!.body))).toEqual({ remove: 'cat' })
    expect(t.dialog).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add kitty' })).toHaveFocus()
    // Nothing more until the lobby shows it.
    expect(screen.getByRole('button', { name: 'Remove Owl' })).toBeDisabled()
    act(() => t.room.push(room(seated(2), 'Fox', { version: 2 })))
    expect(screen.getByRole('button', { name: 'Remove Owl' })).toBeEnabled()
  })

  test('says nothing of a next person when nobody waits, and Keep changes nothing', async () => {
    const t = await ask(seated(3))
    expect(t.dialog).toHaveAccessibleDescription(
      'Cat goes back to the room list and can’t rejoin this room.',
    )
    await t.user.click(screen.getByRole('button', { name: 'Keep Cat' }))
    expect(t.dialog).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Cat' })).toHaveFocus()
    expect(t.fetchImpl).not.toHaveBeenCalled()
  })

  test('whoever made the room has no ×, when someone else is the host', () => {
    const t = setup()
    const [fox, ...others] = seated(3)
    const people = [{ ...fox, madeRoom: true as const }, ...others]
    act(() => t.room.push(room(people, 'Owl', { hostId: 'owl' })))
    expect(screen.queryByRole('button', { name: 'Remove Fox' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Cat' })).toBeEnabled()
  })

  test('the question goes when they leave by themselves', async () => {
    const t = await ask(seated(3))
    act(() => t.room.push(room(seated(2), 'Fox', { version: 2 })))
    expect(t.dialog).not.toBeInTheDocument()
    expect(document.querySelector('main')).not.toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'Add kitty' })).toHaveFocus()
  })

  test('the question goes when someone else is the host, and stays gone', async () => {
    const t = await ask(seated(3))
    act(() => t.room.push(room(seated(3), 'Fox', { hostId: 'owl', version: 2 })))
    expect(t.dialog).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
    act(() => t.room.push(room(seated(3), 'Fox', { version: 3 })))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('a refusal is said in the lobby', async () => {
    const t = await ask(seated(3), { host: async () => json({ error: 'not-seated' }, 409) })
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Remove Cat' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That player has already left')
  })

  test('is for the host, and never offered on their own seat', () => {
    const t = setup()
    act(() => t.room.push(room(seated(3), 'Fox')))
    const names = () =>
      screen.queryAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'))
    expect(names()).toEqual(['Remove Owl', 'Remove Cat'])
    act(() => t.room.push(room(seated(3), 'Owl', { version: 2 })))
    expect(names()).toEqual([])
  })

  test('the one removed lands on the list, which says so and leaves that room out', async () => {
    const mine = { code: 'KTRWM', name: 'Fox’s room', host: 'Fox', seats: 1, playing: false }
    const other = { ...mine, code: 'CDFGH', name: 'Heron’s room', host: 'Heron' }
    const t = setup({
      view: async () =>
        json({ error: 'removed', room: { code: 'KTRWM', name: 'Fox’s room' } }, 403),
      rooms: async () => json({ rooms: [mine, other], full: false }),
    })
    act(() => t.room.push(room(seated(3), 'Cat')))
    await act(() => t.deps.api.view().catch(() => {}))
    expect(
      screen.getByText('The host removed you from Fox’s room. You can join any other room.'),
    ).toHaveFocus()
    expect(await screen.findByRole('button', { name: /^Join Heron’s room/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Join Fox’s room/ })).not.toBeInTheDocument()
    expect(t.room.stop).toHaveBeenCalled()
  })
})
