import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { CARD_DEFS } from '../game/index.js'
import type { LogEntry } from '../game/index.js'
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

test('a player whose phone went quiet is marked away while their seat keeps its turn', () => {
  const t = setup()
  const people = [person('Fox'), person('Owl'), { ...person('Cat'), away: true }]
  act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'), people)))
  expect(screen.getByRole('group', { name: 'Cat, 7 cards, Away' })).toBeInTheDocument()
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
    expect(screen.getByRole('region', { name: 'Fox played Torch at you.' })).toBeInTheDocument()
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
    expect(screen.getByText('Waiting for you to pick 3 cards to burn…')).toBeInTheDocument()
  })
})

describe('the cancel window', () => {
  const cancel = CARD_DEFS.find((d) => d.effect.type === 'cancel')!
  const C = cancel.name
  const an = `${/^[aeiou]/i.test(C) ? 'an' : 'a'} ${C}`
  const sent = (t: ReturnType<typeof setup>) =>
    t.fetchImpl.mock.calls
      .filter(([url]) => String(url) === '/api/action')
      .map(([, init]) => JSON.parse(String(init!.body)))
  const played = { seat: 'fox', card: { id: 'c90', kind: 'snatch' }, target: 'owl' }
  const alibiCard = (id: string) => ({ id, kind: cancel.kind })
  // The fake room's server clock reads 1234; Owl's c7 is a cancel card.
  function windowGame(
    viewer: string | null,
    alibis: { seat: string; card: { id: string; kind: string } }[] = [],
    deadline = 1234 + 5_000,
  ) {
    const log: LogEntry[] = [
      { at: 0, type: 'turn', seat: 'fox', drew: true },
      { at: 1, type: 'play', ...played },
      ...alibis.map((a, i) => ({ at: 2 + i, type: 'alibi' as const, ...a })),
    ]
    return fakeGame(['fox', 'owl', 'cat'], viewer, {
      phase: { kind: 'window', played, alibis, deadline },
      log,
    })
  }
  const panel = () => screen.getByRole('region', { name: /played Snatch/ })
  const alibiButton = () => within(panel()).queryByRole('button')

  test('a fresh window shows the card, that it stands, the countdown and an Alibi button', () => {
    const t = setup()
    act(() => t.room.push(room('Owl', windowGame('owl'))))
    expect(panel()).toHaveAccessibleName('Fox played Snatch at you.')
    expect(panel()).toHaveAttribute('data-state', 'stands')
    expect(panel()).toHaveTextContent(`Stands No ${C} yet. Anyone holding ${an} can cancel it.`)
    const timer = within(panel()).getByRole('timer', { name: `${C} countdown, 5 seconds left` })
    expect(timer).toHaveTextContent('0:05')
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Fox’s Snatch`)
    expect(alibiButton()).toBeEnabled()
    // The turn timer stays paused while the window runs.
    expect(screen.getByRole('timer', { name: 'Turn timer paused' })).toBeInTheDocument()
  })

  test('after one cancel the card shows as cancelled, and the cancel can be cancelled', () => {
    const t = setup()
    const game = windowGame('fox', [{ seat: 'owl', card: alibiCard('c91') }])
    act(() => t.room.push(room('Fox', game)))
    expect(panel()).toHaveAccessibleName('You played Snatch at Owl.')
    expect(panel()).toHaveAttribute('data-state', 'cancelled')
    expect(panel()).toHaveTextContent(
      `Cancelled · 1 ${C} Cancelled by Owl’s ${C}. Anyone holding ${an} can cancel the cancel.`,
    )
    // The player who played the card holds one too (Fox's c7).
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Owl’s ${C}`)
    expect(within(screen.getByRole('log')).getAllByRole('listitem')[0]).toHaveTextContent(
      `Owl played ${C} to cancel your Snatch.`,
    )
  })

  test('after two cancels the card stands again', () => {
    const t = setup()
    const alibis = [
      { seat: 'owl', card: alibiCard('c91') },
      { seat: 'cat', card: alibiCard('c92') },
    ]
    act(() => t.room.push(room('Owl', windowGame('owl', alibis))))
    expect(panel()).toHaveAttribute('data-state', 'stands')
    expect(panel()).toHaveAttribute('data-alibis', '2')
    expect(panel()).toHaveTextContent(
      `Stands · 2 ${C}s Cat’s ${C} cancelled the cancel, so Snatch stands again.`,
    )
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Cat’s ${C}`)
    const lines = within(screen.getByRole('log')).getAllByRole('listitem')
    expect(lines.map((li) => li.textContent).slice(0, 2)).toEqual([
      `Cat played ${C} to cancel your ${C}.`,
      `You played ${C} to cancel Fox’s Snatch.`,
    ])
  })

  test('nobody without a cancel card, out of the game or watching sees a button', () => {
    const t = setup()
    const people = [...NAMES.slice(0, 3).map((n) => person(n)), person('Elk', 'waiting')]
    const noCancel = windowGame('cat')
    noCancel.hand = noCancel.hand!.filter((c) => c.kind !== cancel.kind)
    act(() => t.room.push(room('Cat', noCancel, people)))
    expect(alibiButton()).toBeNull()
    const seen = panel().textContent

    act(() => t.room.push(room('Elk', windowGame(null), people)))
    expect(alibiButton()).toBeNull()
    // Someone with no cancel card sees exactly what a watcher sees.
    expect(panel().textContent).toBe(seen)

    const out = windowGame('cat')
    out.seats[2].out = true
    act(() => t.room.push(room('Cat', out, people)))
    expect(alibiButton()).toBeNull()
  })

  test('one press sends one cancel card, even when you hold several', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = windowGame('owl')
    game.hand!.push(alibiCard('c40'))
    act(() => t.room.push(room('Owl', game)))
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Fox’s Snatch, you hold 2`)
    await user.click(alibiButton()!)
    expect(sent(t)).toEqual([{ action: { type: 'alibi', cardId: 'c7' } }])
    // Until the new view arrives the old one still shows the card.
    expect(alibiButton()).toBeDisabled()
    await user.click(alibiButton()!)
    expect(sent(t)).toHaveLength(1)

    const after = windowGame('owl', [{ seat: 'owl', card: alibiCard('c7') }])
    after.hand = [...after.hand!.filter((c) => c.id !== 'c7'), alibiCard('c40')]
    act(() => t.room.push(room('Owl', after)))
    expect(alibiButton()).toBeEnabled()
    await user.click(alibiButton()!)
    expect(sent(t)).toEqual([
      { action: { type: 'alibi', cardId: 'c7' } },
      { action: { type: 'alibi', cardId: 'c40' } },
    ])
  })

  test('only one cancel is sent while one is on its way', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', windowGame('owl'))))
    await user.click(alibiButton()!)
    expect(alibiButton()).toHaveTextContent(/^Playing…/)
    expect(alibiButton()).toBeDisabled()
    await user.click(screen.getByRole('button', { name: new RegExp(`^${C}:`) }))
    expect(sent(t)).toHaveLength(1)
    await act(async () => answer(json({ version: 4 })))
    expect(sent(t)).toHaveLength(1)
  })

  test('a cancel card in your hand plays as a cancel during the window; other cards do nothing', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', windowGame('owl'))))
    await user.click(screen.getByRole('button', { name: /^Snatch:/ }))
    expect(sent(t)).toEqual([])
    await user.click(screen.getByRole('button', { name: new RegExp(`^${C}:`) }))
    expect(sent(t)).toEqual([{ action: { type: 'alibi', cardId: 'c7' } }])
  })

  test.each([
    [
      () => json({ error: 'wrong-phase' }, 409),
      `Too late: the countdown ran out before your ${C} arrived.`,
    ],
    [() => json({ error: 'card-not-in-hand' }, 409), `That ${C} isn’t in your hand any more.`],
    [() => json({ error: 'busy' }, 503), `The table is busy. Try your ${C} again.`],
    [
      () => Promise.reject(new TypeError('Failed to fetch')),
      `Couldn’t play your ${C}: the table can’t be reached. Check your connection and try again.`,
    ],
  ])('a refused cancel says why and can be tried again (%#)', async (reply, text) => {
    const t = setup({ action: reply as () => Promise<Response> })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', windowGame('owl'))))
    await user.click(alibiButton()!)
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(alibiButton()).toBeEnabled()
  })

  test('“too late” still shows after the window has closed', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    const game = windowGame('owl')
    act(() => t.room.push(room('Owl', game)))
    await user.click(alibiButton()!)
    const closed = fakeGame(['fox', 'owl', 'cat'], 'owl', {
      turn: { seat: 'owl', playsLeft: 1 },
      log: [...game.log, { at: 9, type: 'turn', seat: 'owl', drew: true }],
    })
    act(() => t.room.push(room('Owl', closed)))
    expect(screen.queryByRole('region', { name: /played Snatch/ })).not.toBeInTheDocument()
    await act(async () => answer(json({ error: 'wrong-phase' }, 409)))
    expect(screen.getByRole('alert')).toHaveTextContent('Too late')
  })

  test('once the countdown has run out on this screen, the button and the hand are off', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', windowGame('owl', [], 1000))))
    expect(within(panel()).getByRole('timer')).toHaveTextContent('0:00')
    expect(alibiButton()).toBeDisabled()
    await user.click(screen.getByRole('button', { name: new RegExp(`^${C}:`) }))
    expect(sent(t)).toEqual([])
  })

  test('only a holder is told, in an always-present live region, that they can answer', () => {
    const t = setup()
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
    const live = () => document.querySelector('.play-status [aria-live="polite"]')
    const region = live()
    expect(region).toBeEmptyDOMElement()

    act(() => t.room.push(room('Owl', windowGame('owl'))))
    expect(live()).toBe(region)
    expect(region).toHaveTextContent(`You can play your ${C} now to cancel Fox’s Snatch.`)
    // The timer has no live region of its own, so the seconds are never read out.
    expect(within(panel()).getByRole('timer')).not.toHaveAttribute('aria-live')

    const noCancel = windowGame('cat')
    noCancel.hand = noCancel.hand!.filter((c) => c.kind !== cancel.kind)
    act(() => t.room.push(room('Cat', noCancel)))
    expect(live()).toBeEmptyDOMElement()

    act(() => t.room.push(room('Owl', windowGame('owl', [], 1000))))
    expect(live()).toBeEmptyDOMElement()
  })
})

describe('choices', () => {
  const sent = (t: ReturnType<typeof setup>) =>
    t.fetchImpl.mock.calls
      .filter(([url]) => String(url) === '/api/action')
      .map(([, init]) => JSON.parse(String(init!.body)))
  const torch = { seat: 'fox', card: { id: 'c90', kind: 'torch' }, target: 'owl' }
  const rummage = { seat: 'fox', card: { id: 'c90', kind: 'rummage' }, target: 'owl' }
  // What Fox sees of Owl's hand while picking: other ids and kinds than Owl's own fake hand.
  const owlCards = [
    { id: 'c21', kind: 'torch' },
    { id: 'c25', kind: 'alibi' },
    { id: 'c30', kind: 'watchdog' },
  ]
  // The fake room's server clock reads 1234.
  function choiceGame(
    viewer: string | null,
    played: typeof torch,
    deadline = 1234 + 10_000,
    answered = false,
  ) {
    const burn = played.card.kind === 'torch'
    const chooser = burn ? 'owl' : 'fox'
    const base = fakeGame(['fox', 'owl', 'cat'], viewer)
    let mine
    if (viewer === chooser && !answered) {
      mine = burn
        ? { count: 3, from: 'owl', cards: base.hand! }
        : { count: 1, from: 'owl', cards: owlCards }
    }
    return fakeGame(['fox', 'owl', 'cat'], viewer, {
      phase: {
        kind: 'choice',
        played,
        choices: [{ seat: chooser, count: burn ? 3 : 1, answered }],
        deadline,
        ...(mine ? { mine } : {}),
      },
      log: [
        { at: 0, type: 'turn', seat: 'fox', drew: true },
        { at: 1, type: 'play', ...played },
      ],
    })
  }
  const panel = () => screen.getByRole('region', { name: /./ })
  const picks = () =>
    within(panel())
      .queryAllByRole('button', { pressed: undefined })
      .filter((b) => b.hasAttribute('aria-pressed'))
  const pick = (name: string) =>
    within(panel()).getByRole('button', { name: new RegExp(`^${name}:`) })
  const confirm = () => within(panel()).getByRole('button', { name: /^(Confirm|Sending…)$/ })

  test('the picker of a take sees the target’s cards face up and picks one', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', rummage))))
    expect(panel()).toHaveAccessibleName('Pick 1 card to take from Owl’s hand.')
    expect(panel()).toHaveTextContent('You played Rummage at Owl.')
    expect(panel()).toHaveTextContent('At 0:00 a random pick is made for you.')
    expect(within(panel()).getByRole('timer')).toHaveAccessibleName(
      'Pick countdown, 10 seconds left',
    )
    expect(picks()).toHaveLength(3)
    expect(panel()).toHaveTextContent('0 of 1 picked')
    expect(confirm()).toBeDisabled()

    await user.click(pick('Torch'))
    expect(pick('Torch')).toHaveAttribute('aria-pressed', 'true')
    expect(panel()).toHaveTextContent('1 of 1 picked')
    expect(confirm()).toBeEnabled()
    // With one card to pick, another press swaps the pick.
    await user.click(pick('Watchdog'))
    expect(pick('Torch')).toHaveAttribute('aria-pressed', 'false')
    expect(pick('Watchdog')).toHaveAttribute('aria-pressed', 'true')
    await user.click(pick('Watchdog'))
    expect(panel()).toHaveTextContent('0 of 1 picked')
    expect(confirm()).toBeDisabled()

    await user.click(pick('Alibi'))
    await user.click(confirm())
    expect(sent(t)).toEqual([{ action: { type: 'choose', cardIds: ['c25'] } }])
  })

  test('a burn takes exactly three of your own cards, and one press sends one pick', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', choiceGame('owl', torch))))
    expect(panel()).toHaveAccessibleName('Pick 3 cards to burn.')
    expect(picks()).toHaveLength(7)
    for (const name of ['Snatch', 'Torch']) await user.click(pick(name))
    expect(panel()).toHaveTextContent('2 of 3 picked')
    expect(confirm()).toBeDisabled()
    await user.click(pick('Lie Low'))
    // A full pick takes no more until one is let go.
    await user.click(pick('Rummage'))
    expect(pick('Rummage')).toHaveAttribute('aria-pressed', 'false')
    expect(panel()).toHaveTextContent('3 of 3 picked')

    await user.click(confirm())
    expect(confirm()).toHaveTextContent('Sending…')
    expect(confirm()).toBeDisabled()
    await user.click(confirm())
    expect(sent(t)).toEqual([{ action: { type: 'choose', cardIds: ['c2', 'c4', 'c6'] } }])
    await act(async () => answer(json({ version: 4 })))
    // Until the new view arrives the old one still asks; nothing more goes out.
    expect(panel()).toHaveTextContent('Sent. Waiting for the cards to move…')
    expect(confirm()).toBeDisabled()
    expect(pick('Snatch')).toBeDisabled()
    expect(sent(t)).toHaveLength(1)

    act(() => t.room.push(room('Owl', choiceGame('owl', torch, 1234 + 10_000, true))))
    expect(picks()).toHaveLength(0)
    expect(panel()).toHaveTextContent('Waiting for the cards to move…')
  })

  test('a press on a hand card during a choice plays nothing', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', choiceGame('owl', torch))))
    const hand = screen.getByRole('group', { name: 'Your hand' })
    for (const button of within(hand).getAllByRole('button').slice(0, 3)) {
      await user.click(button)
      await user.click(button)
    }
    expect(sent(t)).toEqual([])
    expect(within(panel()).getByText('0 of 3 picked')).toBeInTheDocument()
  })

  test('everyone else is told who is picking, with no card shown to pick', () => {
    const t = setup()
    const people = [...NAMES.slice(0, 3).map((n) => person(n)), person('Elk', 'waiting')]
    act(() => t.room.push(room('Owl', choiceGame('owl', rummage), people)))
    expect(panel()).toHaveAccessibleName('Fox played Rummage at you.')
    expect(panel()).toHaveTextContent('Waiting for Fox to pick 1 card to take from your hand…')
    expect(picks()).toHaveLength(0)
    expect(within(panel()).queryByRole('button')).toBeNull()
    const seen = panel().textContent

    act(() => t.room.push(room('Elk', choiceGame(null, rummage), people)))
    expect(panel()).toHaveTextContent('Waiting for Fox to pick 1 card to take from Owl’s hand…')
    expect(within(panel()).queryByRole('button')).toBeNull()
    for (const card of owlCards)
      expect(document.querySelector(`[data-card-id="${card.id}"]`)).toBeNull()

    act(() => t.room.push(room('Cat', choiceGame('cat', rummage), people)))
    expect(panel().textContent).toBe(
      seen!.replace('your hand', 'Owl’s hand').replace('at you', 'at Owl'),
    )
  })

  test('once the countdown has run out on this screen, nothing can be picked or sent', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', rummage, 1000))))
    expect(within(panel()).getByRole('timer')).toHaveTextContent('0:00')
    expect(pick('Torch')).toBeDisabled()
    expect(confirm()).toBeDisabled()
    await user.click(pick('Torch'))
    expect(sent(t)).toEqual([])
  })

  test.each([
    [
      () => json({ error: 'wrong-phase' }, 409),
      'Too late: time ran out, so a random pick was made for you.',
    ],
    [() => json({ error: 'card-not-in-hand' }, 409), 'Those cards aren’t there any more.'],
    [() => json({ error: 'busy' }, 503), 'The table is busy. Confirm your pick again.'],
    [
      () => Promise.reject(new TypeError('Failed to fetch')),
      'Couldn’t send your pick: the table can’t be reached. Check your connection and try again.',
    ],
  ])('a refused pick says why and can be sent again (%#)', async (reply, text) => {
    const t = setup({ action: reply as () => Promise<Response> })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', rummage))))
    await user.click(pick('Torch'))
    await user.click(confirm())
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(pick('Torch')).toHaveAttribute('aria-pressed', 'true')
    expect(confirm()).toBeEnabled()
  })

  test('“too late” still shows after the choice has closed', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    const game = choiceGame('fox', rummage)
    act(() => t.room.push(room('Fox', game)))
    await user.click(pick('Torch'))
    await user.click(confirm())
    const closed = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      turn: { seat: 'owl', playsLeft: 1 },
      log: [
        ...game.log,
        { at: 9, type: 'took', seat: 'fox', from: 'owl', count: 1 },
        { at: 9, type: 'turn', seat: 'owl', drew: true },
      ],
    })
    act(() => t.room.push(room('Fox', closed)))
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
    await act(async () => answer(json({ error: 'wrong-phase' }, 409)))
    expect(screen.getByRole('alert')).toHaveTextContent('Too late')
    expect(within(screen.getByRole('log')).getAllByRole('listitem')[0]).toHaveTextContent(
      'You took a card from Owl.',
    )
  })

  test('a pick from one choice never carries into the next', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', rummage))))
    await user.click(pick('Torch'))
    act(() => t.room.push(room('Fox', choiceGame('fox', rummage, 1234 + 12_000))))
    expect(pick('Torch')).toHaveAttribute('aria-pressed', 'false')
    expect(confirm()).toBeDisabled()
  })

  test('focus moves to the panel for the picker only, and the live region says so', () => {
    const t = setup()
    const live = () => document.querySelector('.play-status [aria-live="polite"]')
    act(() => t.room.push(room('Fox', fakeGame(['fox', 'owl', 'cat'], 'fox'))))
    const region = live()
    expect(region).toBeEmptyDOMElement()

    act(() => t.room.push(room('Owl', choiceGame('owl', rummage))))
    expect(panel()).not.toHaveFocus()
    expect(live()).toBeEmptyDOMElement()

    act(() => t.room.push(room('Fox', choiceGame('fox', rummage))))
    expect(panel()).toHaveFocus()
    expect(live()).toBe(region)
    expect(region).toHaveTextContent('Your turn to pick. Pick 1 card to take from Owl’s hand.')
  })

  test('focus stays in the panel when the answered pick goes away', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', choiceGame('owl', torch))))
    for (const name of ['Snatch', 'Torch', 'Lie Low']) await user.click(pick(name))
    await user.click(confirm())
    act(() => t.room.push(room('Owl', choiceGame('owl', torch, 1234 + 10_000, true))))
    expect(panel()).toHaveFocus()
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

describe('game over', () => {
  const ids = ['fox', 'owl', 'cat']
  const ended = (you: string | null, overrides: Parameters<typeof fakeGame>[2] = {}) => {
    const game = fakeGame(ids, you, {
      phase: { kind: 'over', winners: ['cat'], tie: false },
      finishOrder: [['owl'], ['fox']],
      log: [
        { at: 1, type: 'out', seats: ['owl'] },
        { at: 2, type: 'out', seats: ['fox'] },
        { at: 2, type: 'over', winners: ['cat'], tie: false },
      ],
      ...overrides,
    })
    game.seats.forEach((seat) => {
      seat.out = seat.id !== 'cat'
      seat.cardCount = seat.id === 'cat' ? 2 : 0
    })
    if (game.hand) game.hand = game.you === 'cat' ? game.hand.slice(0, 2) : []
    return game
  }
  const playAgain = () => screen.getByRole('button', { name: /^(Play again|Starting…)$/ })

  test('shows the final table with who won, the finishing order and your own place', () => {
    const t = setup()
    act(() => t.room.push(room('Owl', ended('owl'))))
    expect(screen.getByText('Game over')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Cat won the game.' })).toBeInTheDocument()
    expect(screen.getByText('You finished 3rd.')).toBeInTheDocument()
    const order = screen.getByRole('list', { name: 'Finishing order' })
    expect(
      within(order)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['1st Cat', '2nd Fox', '3rd You'])
    expect(screen.getByRole('group', { name: 'Cat, 2 cards' })).toBeInTheDocument()
    expect(screen.getByRole('log')).toHaveTextContent('Cat won the game.')
    expect(screen.getByText('Seated for the next game: Fox, you and Cat.')).toBeInTheDocument()
    expect(screen.getByText('Waiting for Fox to start the next game.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Play again' })).not.toBeInTheDocument()
  })

  test('a tie names everyone in it', () => {
    const t = setup()
    const game = ended('fox', {
      phase: { kind: 'over', winners: ['fox', 'cat'], tie: true },
      finishOrder: [['owl'], ['fox', 'cat']],
    })
    act(() => t.room.push(room('Fox', game)))
    expect(
      screen.getByRole('heading', { name: 'You and Cat tied for the win.' }),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: 'Finishing order' }))
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Tied 1st You and Cat', '3rd Owl'])
  })

  test('the host’s Play again sends one start and stays pressed until the next game shows', async () => {
    let answer!: (response: Response) => void
    const t = setup({ start: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', ended('fox'))))
    expect(screen.getByRole('heading', { name: 'Cat won the game.' })).toBeInTheDocument()
    await user.click(playAgain())
    expect(playAgain()).toHaveTextContent('Starting…')
    expect(playAgain()).toBeDisabled()
    await user.click(playAgain())
    expect(t.fetchImpl).toHaveBeenCalledOnce()
    expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/start')

    await act(async () => answer(json({ version: 4 })))
    expect(playAgain()).toBeDisabled()

    const next = room('Fox', fakeGame(ids, 'fox'), undefined, 3)
    act(() => t.room.push({ ...next, version: 4 }))
    expect(screen.getByText('Game 3')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Finishing order' })).not.toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: 'Your hand' })).getAllByRole('button'),
    ).toHaveLength(8)
  })

  test.each([
    [409, 'not-enough-players', 'Needs 3 players to start. Someone may have just left.'],
    [503, 'busy', 'The table is busy. Try starting again in a moment.'],
  ])(
    'a %i %s Play again is shown in plain words and can be tried again',
    async (status, code, text) => {
      const t = setup({ start: async () => json({ error: code }, status) })
      const user = userEvent.setup()
      act(() => t.room.push(room('Fox', ended('fox'))))
      await user.click(playAgain())
      expect(await screen.findByRole('alert')).toHaveTextContent(text)
      expect(playAgain()).toHaveTextContent('Play again')
      expect(playAgain()).toBeEnabled()
    },
  )

  test('with too few seated for the next game, the host is told why Play again is off', () => {
    const t = setup()
    const people = [person('Fox'), person('Owl')]
    act(() => t.room.push(room('Fox', ended('fox'), people)))
    expect(playAgain()).toBeDisabled()
    expect(playAgain()).toHaveAccessibleDescription('Needs 3 players to start, 2 seated.')
  })

  test('someone who joined after the end sees the result and has a seat in the next game', () => {
    const t = setup()
    const people = [...NAMES.map((n) => person(n))]
    act(() => t.room.push(room('Elk', ended(null), people)))
    expect(screen.getByRole('heading', { name: 'Cat won the game.' })).toBeInTheDocument()
    expect(screen.getByText('You have a seat in the next game.')).toBeInTheDocument()
    expect(screen.getByText('Seated for the next game: Fox, Owl, Cat and you.')).toBeInTheDocument()
    expect(screen.queryByText(/A game is on/)).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  })

  test('someone watching is told so', () => {
    const t = setup()
    const people = [...NAMES.slice(0, 3).map((n) => person(n)), person('Elk', 'watching')]
    act(() => t.room.push(room('Elk', ended(null), people)))
    expect(
      screen.getByText('You’re watching. You’ll get a seat if one frees up.'),
    ).toBeInTheDocument()
  })

  test('a leave question still open when the game ends closes, since nobody needs a bot now', async () => {
    const t = setup()
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', fakeGame(ids, 'owl'))))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(screen.getByRole('group', { name: /A bot plays your seat/ })).toBeInTheDocument()
    act(() => t.room.push(room('Owl', ended('owl'))))
    expect(screen.queryByRole('group', { name: /A bot plays your seat/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave' })).toBeInTheDocument()
  })

  test('at the end, focus goes to Play again for the host and to the result for the others', () => {
    const t = setup()
    act(() => t.room.push(room('Fox', fakeGame(ids, 'fox'))))
    act(() => t.room.push(room('Fox', ended('fox'))))
    expect(playAgain()).toHaveFocus()
    cleanup()

    const u = setup()
    act(() => u.room.push(room('Owl', fakeGame(ids, 'owl'))))
    act(() => u.room.push(room('Owl', ended('owl'))))
    expect(screen.getByRole('heading', { name: 'Cat won the game.' })).toHaveFocus()
  })

  test('at the end, focus outside the table stays where it is', () => {
    const t = setup()
    act(() => t.room.push(room('Owl', fakeGame(ids, 'owl'))))
    const leave = screen.getByRole('button', { name: 'Leave' })
    act(() => leave.focus())
    act(() => t.room.push(room('Owl', ended('owl'))))
    expect(leave).toHaveFocus()
  })

  test('a player can leave without being asked, since nobody needs a bot now', async () => {
    const t = setup({ leave: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', ended('owl'))))
    await user.click(screen.getByRole('button', { name: 'Leave' }))
    expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/leave')
    expect(await screen.findByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
  })
})
