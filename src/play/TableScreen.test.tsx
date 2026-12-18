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
  gameNumber = 2,
) {
  const you = people.find((p) => p.nickname === me)!
  return fakeView({
    version: 3,
    room: {
      people: people.map((p) => ({ ...p, isHost: p.id === 'fox' })),
      hostId: 'fox',
      gameNumber,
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

describe('playing a card', () => {
  const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}:`) })
  const sent = (t: ReturnType<typeof setup>) =>
    t.fetchImpl.mock.calls
      .filter(([url]) => String(url) === '/api/action')
      .map(([, init]) => JSON.parse(String(init!.body)))
  const myTurn = (overrides: Parameters<typeof fakeGame>[2] = {}) =>
    room('Fox', fakeGame(['fox', 'owl', 'cat'], 'fox', overrides))

  test('on your turn a click plays a card that takes no target', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    expect(screen.getByText('Your turn: play a card.')).toBeInTheDocument()
    await user.click(card('Watchdog'))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c5' } }])
  })

  test('a card that targets a player asks who first, and Cancel backs out', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Snatch'))
    const picker = screen.getByRole('group', { name: 'Snatch: pick a player.' })
    const targets = within(picker).getAllByRole('button')
    expect(targets.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Owl, 7 cards',
      'Cat, 7 cards',
      'Cancel',
    ])
    expect(targets[0]).toHaveFocus()
    await user.click(within(picker).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('group', { name: 'Snatch: pick a player.' })).not.toBeInTheDocument()
    expect(card('Snatch')).toHaveFocus()
    expect(sent(t)).toEqual([])

    await user.click(card('Torch'))
    await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c4', target: 'cat' } }])
    expect(screen.queryByRole('group', { name: 'Torch: pick a player.' })).not.toBeInTheDocument()
  })

  test('Escape closes the target picker', async () => {
    const t = setup()
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Torch'))
    expect(screen.getByRole('group', { name: 'Torch: pick a player.' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Torch: pick a player.' })).not.toBeInTheDocument()
  })

  test('shielded and out players are not offered', async () => {
    const t = setup()
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat', 'elk'], 'fox')
    game.seats[1].shielded = true
    game.seats[3] = { ...game.seats[3], out: true, cardCount: 0 }
    act(() =>
      t.room.push(
        room(
          'Fox',
          game,
          NAMES.map((n) => person(n)),
        ),
      ),
    )
    await user.click(card('Torch'))
    const picker = screen.getByRole('group', { name: 'Torch: pick a player.' })
    expect(
      within(picker)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Cat7', 'Cancel'])
  })

  test('with nobody to target, it says so and the card can still be played', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox')
    game.seats[1].shielded = true
    game.seats[2].shielded = true
    act(() => t.room.push(room('Fox', game)))
    await user.click(card('Snatch'))
    expect(
      screen.getByRole('group', { name: /^Nobody can be targeted with Snatch now\./ }),
    ).toHaveTextContent('You can still play it, but nothing happens.')
    await user.click(screen.getByRole('button', { name: 'Play anyway' }))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c2' } }])
  })

  test('when it isn’t your turn, a click plays nothing', async () => {
    const t = setup()
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
    expect(screen.getByText('Waiting for Fox to play a card…')).toBeInTheDocument()
    await user.click(card('Watchdog'))
    expect(sent(t)).toEqual([])
  })

  test.each([
    [() => json({ error: 'card-not-in-hand' }, 409), 'That card isn’t in your hand any more.'],
    [() => json({ error: 'not-playing' }, 403), 'You’re not playing in this game.'],
    [() => json({ error: 'busy' }, 503), 'The table is busy. Try that card again.'],
    [
      () => Promise.reject(new TypeError('Failed to fetch')),
      'Couldn’t play: the table can’t be reached. Check your connection and try again.',
    ],
  ])('a refused play says why and leaves the hand as it was (%#)', async (reply, text) => {
    const t = setup({ action: reply as () => Promise<Response> })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Watchdog'))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    const hand = screen.getByRole('group', { name: 'Your hand' })
    expect(within(hand).getAllByRole('button')).toHaveLength(8)
    expect(card('Watchdog')).toBeInTheDocument()
  })

  test('a refused target keeps the picker open to pick again', async () => {
    const t = setup({ action: async () => json({ error: 'illegal-target' }, 409) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Snatch'))
    await user.click(screen.getByRole('button', { name: 'Owl, 7 cards' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That player can’t be targeted now. Pick someone else.',
    )
    expect(screen.getByRole('group', { name: 'Snatch: pick a player.' })).toBeInTheDocument()
  })

  test('only one play is sent while one is on its way', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Watchdog'))
    expect(screen.getByText('Playing…')).toBeInTheDocument()
    await user.click(card('Shakedown'))
    expect(sent(t)).toHaveLength(1)
    await act(async () => answer(json({ version: 4 })))
    // The old view still shows the card until the new one arrives.
    await user.click(card('Shakedown'))
    expect(sent(t)).toHaveLength(1)
  })

  test('nothing from one game carries into the next, even at the same point in the log', async () => {
    let reply = () => json({ error: 'card-not-in-hand' }, 409)
    const t = setup({ action: async () => reply() })
    const user = userEvent.setup()
    const game = (n: number) => room('Fox', fakeGame(['fox', 'owl', 'cat'], 'fox'), undefined, n)
    act(() => t.room.push(game(2)))
    await user.click(card('Watchdog'))
    expect(await screen.findByRole('alert')).toHaveTextContent('That card isn’t in your hand')
    act(() => t.room.push(game(3)))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    reply = () => json({ version: 4 })
    await user.click(card('Watchdog'))
    expect(sent(t)).toHaveLength(2)
    act(() => t.room.push(game(4)))
    await user.click(card('Watchdog'))
    expect(sent(t)).toHaveLength(3)
  })

  test('a Lie Low turn plays two cards, one after the other', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const log = [{ at: 0, type: 'turn' as const, seat: 'fox', drew: true }]
    act(() => t.room.push(myTurn({ turn: { seat: 'fox', playsLeft: 2 }, log })))
    expect(screen.getByText('Your turn · 2 plays left')).toBeInTheDocument()
    expect(screen.getByText('Your turn: play a card. 2 plays left.')).toBeInTheDocument()
    await user.click(card('Watchdog'))
    expect(sent(t)).toHaveLength(1)

    const after = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      turn: { seat: 'fox', playsLeft: 1 },
      log: [...log, { at: 1, type: 'play', seat: 'fox', card: { id: 'c5', kind: 'watchdog' } }],
    })
    after.hand = after.hand!.filter((c) => c.id !== 'c5')
    act(() => t.room.push(room('Fox', after)))
    expect(screen.getByText('Your turn: play a card.')).toBeInTheDocument()
    await user.click(card('Shakedown'))
    expect(sent(t)).toEqual([
      { action: { type: 'play', cardId: 'c5' } },
      { action: { type: 'play', cardId: 'c3' } },
    ])
  })

  test('a window or a choice shows what the table is waiting for', () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c9', kind: 'torch' }, target: 'owl' }
    act(() =>
      t.room.push(
        room(
          'Owl',
          fakeGame(['fox', 'owl', 'cat'], 'owl', {
            phase: { kind: 'window', played, alibis: [], deadline: 5_000 },
          }),
        ),
      ),
    )
    expect(
      screen.getByText('Fox played Torch at you. Waiting to see if anyone plays an Alibi…'),
    ).toBeInTheDocument()
    act(() =>
      t.room.push(
        room(
          'Owl',
          fakeGame(['fox', 'owl', 'cat'], 'owl', {
            phase: {
              kind: 'choice',
              played,
              choices: [{ seat: 'owl', count: 3, answered: false }],
              deadline: 9_000,
            },
          }),
        ),
      ),
    )
    expect(screen.getByText('Waiting for you to pick 3 cards…')).toBeInTheDocument()
  })
})

describe('turn timer', () => {
  // The fake room's server clock reads 1234.
  const at = (phase: Parameters<typeof fakeGame>[2]) =>
    room('Fox', fakeGame(['fox', 'owl', 'cat'], 'fox', phase))

  test('counts down to the turn deadline on the server’s clock', () => {
    const t = setup()
    act(() => t.room.push(at({ phase: { kind: 'play', deadline: 1234 + 42_000 } })))
    const timer = screen.getByRole('timer', { name: 'Turn timer, 42 seconds left' })
    expect(timer).toHaveTextContent('0:42')
    expect(timer.parentElement).not.toHaveAttribute('data-urgent')
  })

  test('is urgent in the last ten seconds and tells a screen reader once', () => {
    const t = setup()
    act(() => t.room.push(at({ phase: { kind: 'play', deadline: 1234 + 9_000 } })))
    const timer = screen.getByRole('timer', { name: 'Turn timer, 9 seconds left' })
    expect(timer.parentElement).toHaveAttribute('data-urgent')
    expect(timer.parentElement).toHaveTextContent('10 seconds left to play')
  })

  test('shows paused while a window is open', () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c9', kind: 'watchdog' } }
    act(() =>
      t.room.push(at({ phase: { kind: 'window', played, alibis: [], deadline: 1234 + 5_000 } })),
    )
    expect(screen.getByRole('timer', { name: 'Turn timer paused' })).toHaveTextContent('Paused')
  })
})

test('the event log shows the newest line and opens for more', async () => {
  const t = setup()
  const user = userEvent.setup()
  const log = [
    {
      at: 0,
      type: 'play' as const,
      seat: 'fox',
      card: { id: 'c9', kind: 'snatch' },
      target: 'owl',
    },
    { at: 1, type: 'took' as const, seat: 'fox', from: 'owl', count: 2 },
    { at: 2, type: 'turn' as const, seat: 'owl', drew: true },
  ]
  act(() =>
    t.room.push(
      room(
        'Owl',
        fakeGame(['fox', 'owl', 'cat'], 'owl', { turn: { seat: 'owl', playsLeft: 1 }, log }),
      ),
    ),
  )
  const lines = within(screen.getByRole('log')).getAllByRole('listitem')
  expect(lines.map((li) => li.textContent)).toEqual([
    'Fox took 2 cards from you.',
    'Fox played Snatch at you.',
  ])
  const more = screen.getByRole('button', { name: 'More' })
  expect(more).toHaveAttribute('aria-expanded', 'false')
  await user.click(more)
  expect(screen.getByRole('button', { name: 'Less' })).toHaveAttribute('aria-expanded', 'true')
})
