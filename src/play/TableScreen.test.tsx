import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { CARD_DEFS } from '../game/index.js'
import type { LogEntry, MyChoiceView } from '../game/index.js'
import type { PersonView, RoomView, Status } from '../live/index.js'
import { fakeDeps, fakeGame, fakeView, strikeOf } from '../test/fakeRoom'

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
      ...fakeView().room,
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
  expect(screen.getByRole('group', { name: 'Fox, 8 cards, Their turn' })).toBeInTheDocument()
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

test('the table says how many are watching, and nothing when nobody is', () => {
  const t = setup()
  const players = NAMES.slice(0, 3).map((n) => person(n))
  const game = fakeGame(['fox', 'owl', 'cat'], 'owl')
  act(() => t.room.push(room('Owl', game, players)))
  expect(screen.queryByText(/^Spectators/)).not.toBeInTheDocument()
  act(() => t.room.push(room('Owl', game, [...players, person('Elk', 'waiting')])))
  expect(screen.getByText('Spectators: 1')).toBeInTheDocument()
  act(() =>
    t.room.push(
      room('Owl', game, [
        ...players.slice(0, 2),
        person('Cat', 'left'),
        person('Elk', 'waiting'),
        person('Yak', 'watching'),
      ]),
    ),
  )
  expect(screen.getByText('Spectators: 2')).toBeInTheDocument()
  act(() => t.room.push(room('Owl', game, players)))
  expect(screen.queryByText(/^Spectators/)).not.toBeInTheDocument()
})

describe('playing a card', () => {
  const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) })
  const targets = () => [...document.querySelectorAll<HTMLElement>('.seat-target')]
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
    expect(screen.getByRole('heading', { name: 'Your turn' })).toBeInTheDocument()
    await user.click(card('Giant Shield'))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c5' } }])
  })

  test('a card that targets a player asks who first, and Cancel backs out', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Burgle'))
    const picker = screen.getByRole('group', { name: 'Burgle: pick a player.' })
    expect(within(picker).getByRole('heading', { name: 'Burgle who?' })).toBeInTheDocument()
    // The players themselves are the buttons.
    expect(targets().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Owl, 7 cards',
      'Cat, 7 cards',
    ])
    expect(targets()[0]).toHaveFocus()
    expect(targets()[0]).toHaveAccessibleDescription('Burgle who?')
    await user.click(within(picker).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('group', { name: 'Burgle: pick a player.' })).not.toBeInTheDocument()
    expect(targets()).toEqual([])
    expect(card('Burgle')).toHaveFocus()
    expect(sent(t)).toEqual([])

    await user.click(card('Burn'))
    await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c4', target: 'cat' } }])
    expect(screen.queryByRole('group', { name: 'Burn: pick a player.' })).not.toBeInTheDocument()
  })

  test('a card that takes two players asks for each in turn, and sends both', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const hand = [
      { id: 'c1', kind: 'full-combo' },
      { id: 'c2', kind: 'burgle' },
    ]
    act(() => t.room.push(myTurn({ hand })))
    await user.click(card('Full Combo'))
    const first = screen.getByRole('group', {
      name: 'Full Combo: pick a player to take a card from.',
    })
    expect(within(first).getByRole('heading', { name: 'Take from who?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Owl, 7 cards' }))
    expect(sent(t)).toEqual([])
    const second = screen.getByRole('group', {
      name: 'Full Combo at Owl: pick a player to discard a card from, the same one or another.',
    })
    expect(within(second).getByRole('heading', { name: 'Discard from who?' })).toBeInTheDocument()
    expect(targets().map((b) => b.dataset.targetId)).toEqual(['owl', 'cat'])
    expect(targets()[0]).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
    expect(sent(t)).toEqual([
      { action: { type: 'play', cardId: 'c1', target: 'owl', secondTarget: 'cat' } },
    ])
  })

  test('Cancel on the second player backs out of the whole play', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn({ hand: [{ id: 'c1', kind: 'full-combo' }] })))
    await user.click(card('Full Combo'))
    await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('group', { name: /^Full Combo/ })).not.toBeInTheDocument()
    expect(card('Full Combo')).toHaveFocus()
    expect(sent(t)).toEqual([])
  })

  test('Escape closes the target picker', async () => {
    const t = setup()
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Burn'))
    expect(screen.getByRole('group', { name: 'Burn: pick a player.' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Burn: pick a player.' })).not.toBeInTheDocument()
    expect(targets()).toEqual([])
    expect(card('Burn')).toHaveFocus()
  })

  test('shielded and out players are not offered', async () => {
    const t = setup()
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat', 'elk', 'yak'], 'fox')
    game.seats[1].shielded = true
    game.seats[3] = { ...game.seats[3], out: true, cardCount: 0 }
    act(() =>
      t.room.push(
        room(
          'Fox',
          game,
          [...NAMES, 'Yak'].map((n) => person(n)),
        ),
      ),
    )
    await user.click(card('Burn'))
    expect(targets().map((b) => b.dataset.targetId)).toEqual(['cat', 'yak'])
    const aim = (id: string) =>
      document.querySelector(`.seat[data-seat-id="${id}"]`)!.getAttribute('data-aim')
    expect(['owl', 'cat', 'elk', 'yak'].map(aim)).toEqual(['no', 'yes', 'no', 'yes'])
  })

  test('with one player to target, the card goes to them without asking', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox')
    game.seats[1].shielded = true
    act(() => t.room.push(room('Fox', game)))
    await user.click(card('Burgle'))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c2', target: 'cat' } }])
    expect(targets()).toEqual([])
    expect(screen.queryByRole('group', { name: /pick a player/ })).not.toBeInTheDocument()
  })

  test('a card that takes two players goes to the only one there is, twice', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const hand = [
      { id: 'c1', kind: 'full-combo' },
      { id: 'c2', kind: 'burgle' },
    ]
    act(() => t.room.push(room('Fox', fakeGame(['fox', 'owl'], 'fox', { hand }))))
    await user.click(card('Full Combo'))
    expect(sent(t)).toEqual([
      { action: { type: 'play', cardId: 'c1', target: 'owl', secondTarget: 'owl' } },
    ])
  })

  test('on a phone the first tap only enlarges a card, even with one player to target', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', fakeGame(['fox', 'owl'], 'fox'))))
    const tap = () => user.pointer({ keys: '[TouchA]', target: card('Burgle') })
    await tap()
    expect(card('Burgle')).toHaveAttribute('aria-pressed', 'true')
    expect(sent(t)).toEqual([])
    await tap()
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c2', target: 'owl' } }])
  })

  test('a refused play at the only player says why, and the card can be played again', async () => {
    const t = setup({ action: async () => json({ error: 'busy' }, 503) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', fakeGame(['fox', 'owl'], 'fox'))))
    await user.click(card('Burgle'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The table is busy. Try that card again.',
    )
    expect(targets()).toEqual([])
    await user.click(screen.getByRole('heading', { name: 'Your turn' }))
    await user.click(card('Burgle'))
    expect(sent(t)).toHaveLength(2)
  })

  test('with nobody to target, it says so and the card can still be played', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox')
    game.seats[1].shielded = true
    game.seats[2].shielded = true
    act(() => t.room.push(room('Fox', game)))
    await user.click(card('Burgle'))
    expect(
      screen.getByRole('group', { name: /^Nobody can be targeted with Burgle now\./ }),
    ).toHaveTextContent('You can still play it, but nothing happens.')
    await user.click(screen.getByRole('button', { name: 'Play anyway' }))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'c2' } }])
  })

  test('when it isn’t your turn, a click plays nothing', async () => {
    const t = setup()
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
    expect(screen.getByText('Waiting for Fox to play a card…')).toBeInTheDocument()
    await user.click(card('Giant Shield'))
    expect(sent(t)).toEqual([])
  })

  test('off turn you can still arrange your hand; the new order is sent and shown at once', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
    await user.tab()
    while (!document.activeElement?.closest('.hand')) await user.tab()
    const first = (document.activeElement as HTMLElement).dataset.cardId!
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}')
    const order = ['c2', 'c1', 'c3', 'c4', 'c5', 'c6', 'c7']
    expect(first).toBe('c1')
    expect(sent(t)).toEqual([{ action: { type: 'arrange', order } }])
    const shown = [...document.querySelectorAll<HTMLElement>('.hand > [data-card-id]')]
    expect(shown.map((el) => el.dataset.cardId)).toEqual(order)
  })

  test('a finished game offers no arranging', () => {
    const t = setup()
    const over = fakeGame(['fox', 'owl', 'cat'], 'owl', {
      phase: { kind: 'over', winners: ['owl'], tie: false },
    })
    act(() => t.room.push(room('Owl', over)))
    expect(screen.getByRole('group', { name: 'Your hand' })).not.toHaveAttribute('aria-describedby')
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
    await user.click(card('Giant Shield'))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    const hand = screen.getByRole('group', { name: 'Your hand' })
    expect(within(hand).getAllByRole('button')).toHaveLength(8)
    expect(card('Giant Shield')).toBeInTheDocument()
  })

  test('a refused target keeps the picker open to pick again', async () => {
    const t = setup({ action: async () => json({ error: 'illegal-target' }, 409) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Burgle'))
    await user.click(screen.getByRole('button', { name: 'Owl, 7 cards' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That player can’t be targeted now. Pick someone else.',
    )
    expect(screen.getByRole('group', { name: 'Burgle: pick a player.' })).toBeInTheDocument()
  })

  test('only one play is sent while one is on its way', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    await user.click(card('Giant Shield'))
    expect(screen.getByText('Playing…')).toBeInTheDocument()
    await user.click(card('City Tax'))
    expect(sent(t)).toHaveLength(1)
    await act(async () => answer(json({ version: 4 })))
    // The old view still shows the card until the new one arrives.
    await user.click(card('City Tax'))
    expect(sent(t)).toHaveLength(1)
  })

  test('the card leaves your hand as you play it, and a refused play puts it back', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn()))
    const pile = () => screen.getByRole('button', { name: /^Discard pile,/ })
    const before = pile().getAttribute('aria-label')
    await user.click(card('Burgle'))
    await user.click(screen.getByRole('button', { name: 'Owl, 7 cards' }))
    expect(screen.queryByRole('button', { name: /^Burgle,/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Burgle: pick a player.' })).not.toBeInTheDocument()
    expect(pile()).not.toHaveAttribute('aria-label', before)
    // The game log waits for the server's word.
    expect(screen.getByRole('log')).not.toHaveTextContent('Burgle')

    await act(async () => answer(json({ error: 'busy' }, 503)))
    expect(card('Burgle')).toBeInTheDocument()
    expect(pile()).toHaveAttribute('aria-label', before)
    expect(screen.getByRole('group', { name: 'Burgle: pick a player.' })).toBeInTheDocument()
  })

  test('a play refused after the table has moved on still says why', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    const game = myTurn()
    act(() => t.room.push(game))
    await user.click(card('Giant Shield'))
    // Time ran out first, and another card was played for you.
    const { log } = game.game!
    const played = { at: log.length + 1, type: 'turn' as const, seat: 'owl', drew: true }
    act(() =>
      t.room.push({
        ...game,
        version: game.version + 1,
        game: { ...game.game!, log: [...log, played], turn: { seat: 'owl', bonusPlays: 0 } },
      }),
    )
    await act(async () => answer(json({ error: 'wrong-phase' }, 409)))
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(card('Giant Shield')).toBeInTheDocument()
  })

  test('nothing from one game carries into the next, even at the same point in the log', async () => {
    let reply = () => json({ error: 'card-not-in-hand' }, 409)
    const t = setup({ action: async () => reply() })
    const user = userEvent.setup()
    const game = (n: number) => room('Fox', fakeGame(['fox', 'owl', 'cat'], 'fox'), undefined, n)
    act(() => t.room.push(game(2)))
    await user.click(card('Giant Shield'))
    expect(await screen.findByRole('alert')).toHaveTextContent('That card isn’t in your hand')
    act(() => t.room.push(game(3)))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    reply = () => json({ version: 4 })
    await user.click(card('Giant Shield'))
    expect(sent(t)).toHaveLength(2)
    act(() => t.room.push(game(4)))
    await user.click(card('Giant Shield'))
    expect(sent(t)).toHaveLength(3)
  })

  test('a No Retreat turn plays one card, then may play another or end the turn', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const log = [{ at: 0, type: 'turn' as const, seat: 'fox', drew: false }]
    act(() => t.room.push(myTurn({ turn: { seat: 'fox', bonusPlays: 1 }, log })))
    expect(screen.getByText('Your turn · up to 2 plays')).toBeInTheDocument()
    expect(screen.getByText('You may play 1 more after it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'End turn' })).not.toBeInTheDocument()
    await user.click(card('Giant Shield'))
    expect(sent(t)).toHaveLength(1)

    const after = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      turn: { seat: 'fox', bonusPlays: 0 },
      phase: { kind: 'play', deadline: 60_000, optional: true },
      log: [...log, { at: 1, type: 'play', seat: 'fox', card: { id: 'c5', kind: 'giant-shield' } }],
    })
    after.hand = after.hand!.filter((c) => c.id !== 'c5')
    act(() => t.room.push(room('Fox', after)))
    expect(screen.getByText('Your turn · one more play')).toBeInTheDocument()
    expect(screen.getByText('You may play another card, or end your turn.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'End turn' })).toBeInTheDocument()
    await user.click(card('City Tax'))
    expect(sent(t)).toEqual([
      { action: { type: 'play', cardId: 'c5' } },
      { action: { type: 'play', cardId: 'c3' } },
    ])
  })

  test('a window or a choice shows what the table is waiting for', () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c9', kind: 'burn' }, target: 'owl' }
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
    expect(screen.getByRole('region', { name: 'Fox played Burn at you.' })).toBeInTheDocument()
    act(() =>
      t.room.push(
        room(
          'Owl',
          fakeGame(['fox', 'owl', 'cat'], 'owl', {
            phase: {
              kind: 'choice',
              played,
              strike: strikeOf(played),
              choices: [{ seat: 'owl', kind: 'cards', count: 1, own: false, answered: false }],
              deadline: 9_000,
            },
          }),
        ),
      ),
    )
    expect(screen.getByText('Waiting for you to pick 1 card…')).toBeInTheDocument()
  })

  test('an optional play can be used, or ended with End turn', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const optional = { kind: 'play' as const, deadline: 60_000, optional: true as const }
    act(() => t.room.push(myTurn({ phase: optional })))
    expect(screen.getByText('Your turn · one more play')).toBeInTheDocument()
    expect(screen.getByText(/^You may play another card, or end your turn\./)).toBeInTheDocument()
    expect(screen.queryByText('Click a card to play it.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'End turn' }))
    expect(sent(t)).toEqual([{ action: { type: 'endTurn' } }])
    expect(screen.queryByRole('button', { name: 'End turn' })).not.toBeInTheDocument()

    act(() => t.room.push(myTurn({ phase: optional, log: [{ at: 1, type: 'pass', seat: 'owl' }] })))
    await user.click(card('Giant Shield'))
    expect(sent(t)).toEqual([
      { action: { type: 'endTurn' } },
      { action: { type: 'play', cardId: 'c5' } },
    ])
  })

  test('nobody else is offered End turn, and a required play has none', () => {
    const t = setup()
    const optional = { kind: 'play' as const, deadline: 60_000, optional: true as const }
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl', { phase: optional }))))
    expect(
      screen.getByText('Waiting for Fox to play another card or end their turn…'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'End turn' })).not.toBeInTheDocument()
    act(() => t.room.push(myTurn()))
    expect(screen.queryByRole('button', { name: 'End turn' })).not.toBeInTheDocument()
  })

  test('a refused End turn says why', async () => {
    const t = setup({ action: async () => json({ error: 'must-play' }, 409) })
    const user = userEvent.setup()
    act(() => t.room.push(myTurn({ phase: { kind: 'play', deadline: 60_000, optional: true } })))
    await user.click(screen.getByRole('button', { name: 'End turn' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You still have to play a card this turn.',
    )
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
  const played = { seat: 'fox', card: { id: 'c90', kind: 'burgle' }, target: 'owl' }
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
  const panel = () => screen.getByRole('region', { name: /played Burgle/ })
  const alibiButton = () => within(panel()).queryByRole('button')

  test('a fresh window shows the card, that it stands, the countdown and an Decoy Trap button', () => {
    const t = setup()
    act(() => t.room.push(room('Owl', windowGame('owl'))))
    expect(panel()).toHaveAccessibleName('Fox played Burgle at you.')
    expect(panel()).toHaveAttribute('data-state', 'stands')
    expect(panel()).toHaveTextContent(`Stands No ${C} yet. Anyone holding ${an} can cancel it.`)
    const timer = within(panel()).getByRole('timer', { name: `${C} countdown, 5 seconds left` })
    expect(timer).toHaveTextContent('0:05')
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Fox’s Burgle`)
    expect(alibiButton()).toBeEnabled()
    // The turn's own timer has stopped, and says nothing.
    expect(screen.getAllByRole('timer')).toEqual([timer])
  })

  test('after one cancel the card shows as cancelled, and the cancel can be cancelled', () => {
    const t = setup()
    const game = windowGame('fox', [{ seat: 'owl', card: alibiCard('c91') }])
    act(() => t.room.push(room('Fox', game)))
    expect(panel()).toHaveAccessibleName('You played Burgle at Owl.')
    expect(panel()).toHaveAttribute('data-state', 'cancelled')
    expect(panel()).toHaveTextContent(
      `Cancelled · 1 ${C} Cancelled by Owl’s ${C}. Anyone holding ${an} can cancel the cancel.`,
    )
    // The player who played the card holds one too (Fox's c7).
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Owl’s ${C}`)
    expect(within(screen.getByRole('log')).getAllByRole('listitem').at(-1)!).toHaveTextContent(
      `Owl played ${C} to cancel your Burgle.`,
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
      `Stands · 2 ${C}s Cat’s ${C} cancelled the cancel, so Burgle stands again.`,
    )
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Cat’s ${C}`)
    const lines = within(screen.getByRole('log')).getAllByRole('listitem')
    expect(lines.map((li) => li.textContent).slice(-2)).toEqual([
      `You played ${C} to cancel Fox’s Burgle.`,
      `Cat played ${C} to cancel your ${C}.`,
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
    expect(alibiButton()).toHaveAccessibleName(`Play ${C} to cancel Fox’s Burgle, you hold 2`)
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
    await user.click(screen.getByRole('button', { name: new RegExp(`^${C},`) }))
    expect(sent(t)).toHaveLength(1)
    await act(async () => answer(json({ version: 4 })))
    expect(sent(t)).toHaveLength(1)
  })

  test('a cancel card in your hand plays as a cancel during the window; other cards do nothing', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', windowGame('owl'))))
    await user.click(screen.getByRole('button', { name: /^Burgle,/ }))
    expect(sent(t)).toEqual([])
    await user.click(screen.getByRole('button', { name: new RegExp(`^${C},`) }))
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
      turn: { seat: 'owl', bonusPlays: 0 },
      log: [...game.log, { at: 9, type: 'turn', seat: 'owl', drew: true }],
    })
    act(() => t.room.push(room('Owl', closed)))
    expect(screen.queryByRole('region', { name: /played Burgle/ })).not.toBeInTheDocument()
    await act(async () => answer(json({ error: 'wrong-phase' }, 409)))
    expect(screen.getByRole('alert')).toHaveTextContent('Too late')
  })

  test('once the countdown has run out on this screen, the button and the hand are off', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', windowGame('owl', [], 1000))))
    expect(within(panel()).getByRole('timer')).toHaveTextContent('0:00')
    expect(alibiButton()).toBeDisabled()
    await user.click(screen.getByRole('button', { name: new RegExp(`^${C},`) }))
    expect(sent(t)).toEqual([])
  })

  test('the cards you could answer with rise and glow until you answer or time runs out', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    const ready = () =>
      [...document.querySelectorAll<HTMLElement>('.hand > [data-ready]')].map(
        (card) => card.dataset.cardId,
      )
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
    expect(ready()).toEqual([])

    const game = windowGame('owl')
    game.hand!.push({ id: 'c40', kind: 'counterattack' })
    act(() => t.room.push(room('Owl', game)))
    expect(ready()).toEqual(['c7', 'c40'])
    await user.click(within(panel()).getByRole('button', { name: /^Play .* to cancel/ }))
    expect(ready()).toEqual([])
    await act(async () => answer(json({ version: 4 })))
    expect(ready()).toEqual([])

    cleanup()
    const other = setup()
    act(() => other.room.push(room('Cat', windowGame('cat'))))
    expect(ready()).toEqual(['c7'])
    act(() => other.room.push(room('Cat', windowGame('cat', [], 1000))))
    expect(ready()).toEqual([])
  })

  test('only a holder is told, in an always-present live region, that they can answer', () => {
    const t = setup()
    act(() => t.room.push(room('Owl', fakeGame(['fox', 'owl', 'cat'], 'owl'))))
    const live = () => document.querySelector('.play-status > [aria-live="polite"]')
    const region = live()
    expect(region).toBeEmptyDOMElement()

    act(() => t.room.push(room('Owl', windowGame('owl'))))
    expect(live()).toBe(region)
    expect(region).toHaveTextContent(`You can play your ${C} now to cancel Fox’s Burgle.`)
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
  type PlayedCard = { seat: string; card: { id: string; kind: string }; target?: string }
  const tax: PlayedCard = { seat: 'fox', card: { id: 'c90', kind: 'city-tax' } }
  const pickpocket: PlayedCard = {
    seat: 'fox',
    card: { id: 'c90', kind: 'pickpocket' },
    target: 'owl',
  }
  const loot: PlayedCard = {
    seat: 'fox',
    card: { id: 'c90', kind: 'looting-spree' },
    target: 'owl',
  }
  // What Fox sees of Owl's hand while picking: other ids and kinds than Owl's own fake hand.
  const owlCards = [
    { id: 'c21', kind: 'burn' },
    { id: 'c25', kind: 'decoy-trap' },
    { id: 'c30', kind: 'giant-shield' },
  ]
  // The fake room's server clock reads 1234.
  function choiceGame(
    viewer: string | null,
    played: PlayedCard,
    deadline = 1234 + 10_000,
    answered = false,
  ) {
    const give = played.card.kind === 'city-tax'
    const rarity = played.card.kind === 'looting-spree'
    const chooser = give ? 'owl' : 'fox'
    const base = fakeGame(['fox', 'owl', 'cat'], viewer)
    let mine: MyChoiceView | undefined
    if (viewer === chooser && !answered) {
      if (give) mine = { kind: 'cards', count: 1, from: 'owl', cards: base.hand! }
      else if (rarity)
        mine = { kind: 'rarity', from: 'owl', options: ['common', 'rare', 'legendary'] }
      else mine = { kind: 'cards', count: 1, from: 'owl', cards: owlCards }
    }
    return fakeGame(['fox', 'owl', 'cat'], viewer, {
      phase: {
        kind: 'choice',
        played,
        strike: strikeOf(played),
        choices: [
          { seat: chooser, kind: rarity ? 'rarity' : 'cards', count: 1, own: give, answered },
        ],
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
    within(panel()).getByRole('button', { name: new RegExp(`^${name},`) })
  const confirm = () => within(panel()).getByRole('button', { name: /^(Confirm|Sending…)$/ })

  test('the picker of a take sees the target’s cards face up and picks one', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', pickpocket))))
    expect(panel()).toHaveAccessibleName('Pick 1 card to take from Owl’s hand.')
    expect(panel()).toHaveTextContent('You played Pickpocket at Owl.')
    expect(panel()).toHaveTextContent('At 0:00 a random pick is made for you.')
    expect(within(panel()).getByRole('timer')).toHaveAccessibleName(
      'Pick countdown, 10 seconds left',
    )
    expect(picks()).toHaveLength(3)
    expect(panel()).toHaveTextContent('0 of 1 picked')
    expect(confirm()).toBeDisabled()

    await user.click(pick('Burn'))
    expect(pick('Burn')).toHaveAttribute('aria-pressed', 'true')
    expect(panel()).toHaveTextContent('1 of 1 picked')
    expect(confirm()).toBeEnabled()
    // With one card to pick, another press swaps the pick.
    await user.click(pick('Giant Shield'))
    expect(pick('Burn')).toHaveAttribute('aria-pressed', 'false')
    expect(pick('Giant Shield')).toHaveAttribute('aria-pressed', 'true')
    await user.click(pick('Giant Shield'))
    expect(panel()).toHaveTextContent('0 of 1 picked')
    expect(confirm()).toBeDisabled()

    await user.click(pick('Decoy Trap'))
    await user.click(confirm())
    expect(sent(t)).toEqual([{ action: { type: 'choose', cardIds: ['c25'] } }])
  })

  test('a City Tax giver picks one of their own cards, and one press sends one pick', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', choiceGame('owl', tax))))
    expect(panel()).toHaveAccessibleName('Pick 1 card to give to Fox.')
    expect(picks()).toHaveLength(7)
    await user.click(pick('Burgle'))
    expect(panel()).toHaveTextContent('1 of 1 picked')

    await user.click(confirm())
    expect(confirm()).toHaveTextContent('Sending…')
    expect(confirm()).toBeDisabled()
    await user.click(confirm())
    expect(sent(t)).toEqual([{ action: { type: 'choose', cardIds: ['c2'] } }])
    await act(async () => answer(json({ version: 4 })))
    // Until the new view arrives the old one still asks; nothing more goes out.
    expect(panel()).toHaveTextContent('Sent. Waiting for the cards to move…')
    expect(confirm()).toBeDisabled()
    expect(pick('Burgle')).toBeDisabled()
    expect(sent(t)).toHaveLength(1)

    act(() => t.room.push(room('Owl', choiceGame('owl', tax, 1234 + 10_000, true))))
    expect(picks()).toHaveLength(0)
    expect(panel()).toHaveTextContent('Waiting for the cards to move…')
  })

  test('a Recycle has everyone, its player too, pick a card of their own to discard', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const played: PlayedCard = { seat: 'fox', card: { id: 'c90', kind: 'recycle' } }
    const choices = ['fox', 'owl', 'cat'].map((seat) => ({
      seat,
      kind: 'cards' as const,
      count: 1,
      own: true,
      answered: seat === 'cat',
    }))
    const phase = {
      kind: 'choice' as const,
      played,
      strike: strikeOf(played),
      choices,
      deadline: 1234 + 200_000,
    }
    const log: LogEntry[] = [{ at: 1, type: 'play', ...played }]
    const owl = fakeGame(['fox', 'owl', 'cat'], 'owl')
    const mine: MyChoiceView = { kind: 'cards', count: 1, from: 'owl', cards: owl.hand! }
    act(() => t.room.push(room('Owl', { ...owl, phase: { ...phase, mine }, log })))
    expect(panel()).toHaveAccessibleName('Pick 1 card to discard.')
    expect(panel()).toHaveTextContent('Fox played Recycle.')
    expect(panel()).toHaveTextContent('Cat has picked.')
    expect(within(panel()).getByRole('timer')).toHaveTextContent('3:20')
    expect(picks()).toHaveLength(7)
    await user.click(pick('Burn'))
    await user.click(confirm())
    expect(sent(t)).toEqual([{ action: { type: 'choose', cardIds: ['c4'] } }])

    act(() => t.room.push(room('Cat', fakeGame(['fox', 'owl', 'cat'], 'cat', { phase, log }))))
    expect(panel()).toHaveTextContent('Waiting for Fox and Owl to each pick 1 card to discard…')
  })

  test('the Looting Spree player picks a rarity with one press; the target only waits', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', loot))))
    expect(panel()).toHaveAccessibleName('Pick a rarity to loot from Owl’s hand.')
    expect(panel()).toHaveFocus()
    await user.click(within(panel()).getByRole('button', { name: 'Rare' }))
    await user.click(within(panel()).getByRole('button', { name: 'Legendary' }))
    expect(sent(t)).toEqual([{ action: { type: 'pickRarity', rarity: 'rare' } }])
    await act(async () => answer(json({ version: 4 })))
    expect(panel()).toHaveTextContent('Sent. Waiting for the cards to move…')
    for (const button of within(panel()).getAllByRole('button')) expect(button).toBeDisabled()

    act(() => t.room.push(room('Owl', choiceGame('owl', loot))))
    expect(panel()).toHaveTextContent('Waiting for Fox to pick a rarity to loot from your hand…')
    expect(within(panel()).queryByRole('button')).toBeNull()
  })

  test('a refused rarity pick says why', async () => {
    const t = setup({ action: async () => json({ error: 'wrong-phase' }, 409) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', loot))))
    await user.click(within(panel()).getByRole('button', { name: 'Common' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too late')
  })

  test('a press on a hand card during a choice plays nothing', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', choiceGame('owl', tax))))
    const hand = screen.getByRole('group', { name: 'Your hand' })
    for (const button of within(hand).getAllByRole('button').slice(0, 3)) {
      await user.click(button)
      await user.click(button)
    }
    expect(sent(t)).toEqual([])
    expect(within(panel()).getByText('0 of 1 picked')).toBeInTheDocument()
  })

  test('everyone else is told who is picking, with no card shown to pick', () => {
    const t = setup()
    const people = [...NAMES.slice(0, 3).map((n) => person(n)), person('Elk', 'waiting')]
    act(() => t.room.push(room('Owl', choiceGame('owl', pickpocket), people)))
    expect(panel()).toHaveAccessibleName('Fox played Pickpocket at you.')
    expect(panel()).toHaveTextContent('Waiting for Fox to pick 1 card to take from your hand…')
    expect(picks()).toHaveLength(0)
    expect(within(panel()).queryByRole('button')).toBeNull()
    const seen = panel().textContent

    act(() => t.room.push(room('Elk', choiceGame(null, pickpocket), people)))
    expect(panel()).toHaveTextContent('Waiting for Fox to pick 1 card to take from Owl’s hand…')
    expect(within(panel()).queryByRole('button')).toBeNull()
    for (const card of owlCards)
      expect(document.querySelector(`[data-card-id="${card.id}"]`)).toBeNull()

    act(() => t.room.push(room('Cat', choiceGame('cat', pickpocket), people)))
    expect(panel().textContent).toBe(
      seen!.replace('your hand', 'Owl’s hand').replace('at you', 'at Owl'),
    )
  })

  test('once the countdown has run out on this screen, nothing can be picked or sent', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', pickpocket, 1000))))
    expect(within(panel()).getByRole('timer')).toHaveTextContent('0:00')
    expect(pick('Burn')).toBeDisabled()
    expect(confirm()).toBeDisabled()
    await user.click(pick('Burn'))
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
    act(() => t.room.push(room('Fox', choiceGame('fox', pickpocket))))
    await user.click(pick('Burn'))
    await user.click(confirm())
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(pick('Burn')).toHaveAttribute('aria-pressed', 'true')
    expect(confirm()).toBeEnabled()
  })

  test('“too late” still shows after the choice has closed', async () => {
    let answer: (response: Response) => void = () => {}
    const t = setup({ action: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    const game = choiceGame('fox', pickpocket)
    act(() => t.room.push(room('Fox', game)))
    await user.click(pick('Burn'))
    await user.click(confirm())
    const closed = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      turn: { seat: 'owl', bonusPlays: 0 },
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
    expect(within(screen.getByRole('log')).getAllByRole('listitem').at(-1)!).toHaveTextContent(
      'You took a card from Owl.',
    )
  })

  test('a pick from one choice never carries into the next', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', choiceGame('fox', pickpocket))))
    await user.click(pick('Burn'))
    act(() => t.room.push(room('Fox', choiceGame('fox', pickpocket, 1234 + 12_000))))
    expect(pick('Burn')).toHaveAttribute('aria-pressed', 'false')
    expect(confirm()).toBeDisabled()
  })

  test('focus moves to the panel for the picker only, and the live region says so', () => {
    const t = setup()
    const live = () => document.querySelector('.play-status > [aria-live="polite"]')
    act(() => t.room.push(room('Fox', fakeGame(['fox', 'owl', 'cat'], 'fox'))))
    const region = live()
    expect(region).toBeEmptyDOMElement()

    act(() => t.room.push(room('Owl', choiceGame('owl', pickpocket))))
    expect(panel()).not.toHaveFocus()
    expect(live()).toBeEmptyDOMElement()

    act(() => t.room.push(room('Fox', choiceGame('fox', pickpocket))))
    expect(panel()).toHaveFocus()
    expect(live()).toBe(region)
    expect(region).toHaveTextContent('Your turn to pick. Pick 1 card to take from Owl’s hand.')
  })

  test('focus stays in the panel when the answered pick goes away', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Owl', choiceGame('owl', tax))))
    await user.click(pick('Burgle'))
    await user.click(confirm())
    act(() => t.room.push(room('Owl', choiceGame('owl', tax, 1234 + 10_000, true))))
    expect(panel()).toHaveFocus()
  })

  describe('face down', () => {
    const burgle: PlayedCard = { seat: 'fox', card: { id: 'c90', kind: 'burgle' }, target: 'owl' }
    const boom: PlayedCard = { seat: 'fox', card: { id: 'c90', kind: 'corpse-explosion' } }
    function blindGame(viewer: string | null, played: PlayedCard, froms: string[], count = 2) {
      const discard = played.card.kind === 'corpse-explosion'
      const choices = froms.map((from) => ({
        seat: 'fox',
        kind: 'blind' as const,
        count,
        own: false,
        answered: false,
        from,
        ...(discard ? { discard: true as const } : {}),
      }))
      const picks = froms.map((from, i) => ({ from, count, size: 5 + i }))
      return fakeGame(['fox', 'owl', 'cat'], viewer, {
        phase: {
          kind: 'choice',
          played,
          strike: strikeOf(played),
          choices,
          deadline: 1234 + 10_000,
          ...(discard ? { round: 1 } : {}),
          ...(viewer === 'fox' ? { mine: { kind: 'blind' as const, picks, discard } } : {}),
        },
        log: [
          { at: 0, type: 'turn', seat: 'fox', drew: true },
          { at: 1, type: 'play', ...played },
        ],
      })
    }
    const backs = (owner: string) =>
      within(within(panel()).getByRole('group', { name: `${owner} face-down cards` })).getAllByRole(
        'button',
      )

    test('the picker taps face-down places in the owner’s order and confirms them', async () => {
      const t = setup({ action: async () => json({ version: 4 }) })
      const user = userEvent.setup()
      act(() => t.room.push(room('Fox', blindGame('fox', burgle, ['owl']))))
      expect(panel()).toHaveAccessibleName('Pick 2 cards from Owl’s hand.')
      expect(panel()).toHaveTextContent('Owl’s hand: pick 2 of 5')
      expect(backs('Owl’s')).toHaveLength(5)
      expect(backs('Owl’s')[0]).toHaveAccessibleName('Owl’s card 1 of 5, face down')
      // Nothing on a back says what the card is.
      for (const back of backs('Owl’s')) expect(back).not.toHaveAttribute('data-kind')
      expect(confirm()).toBeDisabled()

      await user.click(backs('Owl’s')[3])
      await user.click(backs('Owl’s')[0])
      expect(panel()).toHaveTextContent('2 of 2 picked')
      // Full, so a third place can't be added until one is let go.
      await user.click(backs('Owl’s')[1])
      expect(backs('Owl’s')[1]).toHaveAttribute('aria-pressed', 'false')
      await user.click(backs('Owl’s')[3])
      await user.click(backs('Owl’s')[4])
      await user.click(confirm())
      expect(sent(t)).toEqual([{ action: { type: 'choose', spots: [[0, 4]] } }])
    })

    test('the target and everyone else see who is picking from whom', () => {
      const t = setup()
      act(() => t.room.push(room('Owl', blindGame('owl', burgle, ['owl']))))
      expect(panel()).toHaveTextContent('Fox is picking from your hand…')
      expect(within(panel()).queryAllByRole('button')).toHaveLength(0)
      cleanup()
      const u = setup()
      act(() => u.room.push(room('Cat', blindGame('cat', burgle, ['owl']))))
      expect(panel()).toHaveTextContent('Fox is picking from Owl’s hand…')
    })

    test('an explosion round picks one from each hand in one answer', async () => {
      const t = setup({ action: async () => json({ version: 4 }) })
      const user = userEvent.setup()
      act(() => t.room.push(room('Fox', blindGame('fox', boom, ['owl', 'cat'], 1))))
      expect(panel()).toHaveAccessibleName('Explosion 1: pick 1 card from each player to discard.')
      expect(backs('Owl’s')).toHaveLength(5)
      expect(backs('Cat’s')).toHaveLength(6)
      await user.click(backs('Cat’s')[5])
      expect(confirm()).toBeDisabled()
      await user.click(backs('Owl’s')[2])
      // One place per hand: another press in the same row moves it.
      await user.click(backs('Owl’s')[1])
      expect(backs('Owl’s')[2]).toHaveAttribute('aria-pressed', 'false')
      await user.click(confirm())
      expect(sent(t)).toEqual([{ action: { type: 'choose', spots: [[1], [5]] } }])
    })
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

  test('sits under whose turn it is, said once, and your own turn glows the table', () => {
    const t = setup()
    act(() => t.room.push(at({ phase: { kind: 'play', deadline: 1234 + 42_000 } })))
    const status = document.querySelector<HTMLElement>('.play-status')!
    expect(within(status).getByRole('heading', { name: 'Your turn' })).toBeInTheDocument()
    expect(within(status).getByRole('timer')).toHaveTextContent('0:42')
    // Not said twice: the header keeps only the game number.
    expect(document.querySelector('.table-turn')).toHaveTextContent(/^Game 2\s*$/)
    expect(screen.getAllByRole('timer')).toHaveLength(1)
    expect(document.querySelector('.turn-aura')).toHaveAttribute('data-on')
  })

  test('sits in the same place on someone else’s turn, with no glow', () => {
    const t = setup()
    act(() =>
      t.room.push(
        room(
          'Owl',
          fakeGame(['fox', 'owl', 'cat'], 'owl', {
            phase: { kind: 'play', deadline: 1234 + 42_000 },
          }),
        ),
      ),
    )
    const status = document.querySelector<HTMLElement>('.play-status')!
    expect(within(status).getByRole('heading', { name: 'Fox’s turn' })).toBeInTheDocument()
    expect(screen.getAllByText('Fox’s turn')).toHaveLength(1)
    expect(within(status).getByRole('timer')).toHaveTextContent('0:42')
    expect(screen.getAllByRole('timer')).toHaveLength(1)
    expect(document.querySelector('.turn-aura')).not.toHaveAttribute('data-on')
  })

  test('only the window counts down while one is open, for players and watchers', () => {
    const t = setup()
    const played = { seat: 'fox', card: { id: 'c9', kind: 'giant-shield' } }
    const phase = { kind: 'window' as const, played, alibis: [], deadline: 1234 + 5_000 }
    act(() => t.room.push(at({ phase })))
    const only = () => {
      expect(screen.getAllByRole('timer')).toHaveLength(1)
      expect(
        within(document.querySelector<HTMLElement>('.window-panel')!).getByRole('timer'),
      ).toHaveTextContent('0:05')
      expect(document.body).not.toHaveTextContent(/paused/i)
    }
    only()
    // Still your turn, so the glow stays, and the header says so while the window has its place.
    expect(document.querySelector('.table-turn')).toHaveTextContent('Your turn')
    expect(document.querySelector('.status-title')).toBeNull()
    expect(document.querySelector('.turn-aura')).toHaveAttribute('data-on')
    const people = [...NAMES.slice(0, 3).map((n) => person(n)), person('Pig', 'watching')]
    const watched = room('Pig', fakeGame(['fox', 'owl', 'cat'], null, { phase }), people)
    act(() => t.room.push({ ...watched, version: 4 }))
    only()
  })
})

test('the chat tells what happened, newest last, for the turns the server still sends', () => {
  const t = setup()
  const log = [
    {
      at: 0,
      type: 'play' as const,
      seat: 'fox',
      card: { id: 'c9', kind: 'burgle' },
      target: 'owl',
    },
    { at: 1, type: 'took' as const, seat: 'fox', from: 'owl', count: 2 },
    { at: 2, type: 'turn' as const, seat: 'owl', drew: true },
  ]
  act(() =>
    t.room.push(
      room(
        'Owl',
        fakeGame(['fox', 'owl', 'cat'], 'owl', {
          turn: { seat: 'owl', bonusPlays: 0 },
          log,
        }),
      ),
    ),
  )
  const lines = within(screen.getByRole('log')).getAllByRole('listitem')
  expect(lines.map((li) => li.textContent)).toEqual([
    'Fox played Burgle at you.',
    'Fox took 2 cards from you.',
  ])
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
  const back = () => screen.getByRole('button', { name: /^(Back to lobby|Going back…)$/ })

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
    expect(screen.getByText('Waiting for Fox to go back to the lobby.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back to lobby' })).not.toBeInTheDocument()
  })

  test('kitties keep their cat at the table and in the finishing order', () => {
    const t = setup()
    const people = NAMES.slice(0, 3).map((n) => person(n))
    people[2] = { ...people[2], kitty: true }
    act(() => t.room.push(room('Owl', ended('owl'), people)))
    expect(screen.getByRole('group', { name: 'Cat, 2 cards, Kitty' })).toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Finishing order' })).getAllByRole(
      'listitem',
    )
    expect(rows.map((li) => li.textContent)).toEqual(['1st Cat', '2nd Fox', '3rd You'])
    expect(rows.map((li) => within(li).queryAllByRole('img', { name: 'Kitty' }).length)).toEqual([
      1, 0, 0,
    ])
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

  test('the host’s Back to lobby is sent once and stays pressed until the lobby shows', async () => {
    let answer!: (response: Response) => void
    const t = setup({ host: () => new Promise((resolve) => (answer = resolve)) })
    const user = userEvent.setup()
    act(() => t.room.push(room('Fox', ended('fox'))))
    expect(screen.getByRole('heading', { name: 'Cat won the game.' })).toBeInTheDocument()
    await user.click(back())
    expect(back()).toHaveTextContent('Going back…')
    expect(back()).toBeDisabled()
    await user.click(back())
    expect(t.fetchImpl).toHaveBeenCalledOnce()
    expect(String(t.fetchImpl.mock.calls[0][0])).toBe('/api/host')

    await act(async () => answer(json({ version: 4 })))
    expect(back()).toBeDisabled()

    act(() => t.room.push({ ...room('Fox', null), version: 4 }))
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Finishing order' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start the game' })).toBeEnabled()
  })

  test.each([
    [403, 'not-host', 'Only the host can take everyone back to the lobby.'],
    [409, 'game-running', 'The next game has already started.'],
    [503, 'busy', 'The table is busy. Try again in a moment.'],
  ])(
    'a %i %s Back to lobby is shown in plain words and can be tried again',
    async (status, code, text) => {
      const t = setup({ host: async () => json({ error: code }, status) })
      const user = userEvent.setup()
      act(() => t.room.push(room('Fox', ended('fox'))))
      await user.click(back())
      expect(await screen.findByRole('alert')).toHaveTextContent(text)
      expect(back()).toHaveTextContent('Back to lobby')
      expect(back()).toBeEnabled()
    },
  )

  test('with everyone else gone, the host can still go back to the lobby', () => {
    const t = setup()
    const people = [person('Fox'), person('Owl', 'left'), person('Cat', 'left')]
    act(() => t.room.push(room('Fox', ended('fox'), people)))
    expect(back()).toBeEnabled()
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

  test('at the end, focus goes to Back to lobby for the host and to the result for the others', () => {
    const t = setup()
    act(() => t.room.push(room('Fox', fakeGame(ids, 'fox'))))
    act(() => t.room.push(room('Fox', ended('fox'))))
    expect(back()).toHaveFocus()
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

describe('the new legendaries at the table', () => {
  const nameOf = (type: string) => CARD_DEFS.find((d) => d.effect.type === type)!.name
  const CA = nameOf('reflect')
  const DW = nameOf('double')
  const sent = (t: ReturnType<typeof setup>) =>
    t.fetchImpl.mock.calls
      .filter(([url]) => String(url) === '/api/action')
      .map(([, init]) => JSON.parse(String(init!.body)))
  const hand = (kinds: string[]) => kinds.map((kind, i) => ({ id: `h${i}`, kind }))
  const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) })

  test('a Dual Wield asks for its partner, then the target, and sends them as one play', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      hand: hand(['dual-wield', 'burgle', 'giant-shield']),
    })
    act(() => t.room.push(room('Fox', game)))
    await user.click(card(DW))
    const pairing = screen.getByRole('group', {
      name: `${DW}: pick a card from your hand to play with it.`,
    })
    expect(within(pairing).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.click(card('Burgle'))
    expect(screen.getByRole('group', { name: `Burgle with ${DW}: pick a player.` })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Cat, 7 cards' }))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'h1', target: 'cat', with: 'h0' } }])
  })

  test('with one player to target, a Dual Wield asks only for its partner', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      hand: hand(['dual-wield', 'burgle', 'giant-shield']),
    })
    game.seats[2].shielded = true
    act(() => t.room.push(room('Fox', game)))
    await user.click(card(DW))
    expect(
      screen.getByRole('group', { name: `${DW}: pick a card from your hand to play with it.` }),
    ).toBeVisible()
    expect(sent(t)).toEqual([])
    await user.click(card('Burgle'))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'h1', target: 'owl', with: 'h0' } }])
    expect(screen.queryByRole('group', { name: /pick a (card|player)/ })).not.toBeInTheDocument()
  })

  test('pressing the Dual Wield again keeps waiting for its partner', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      hand: hand(['dual-wield', 'burgle', 'giant-shield']),
    })
    act(() => t.room.push(room('Fox', game)))
    await user.click(card(DW))
    await user.click(card(DW))
    expect(sent(t)).toEqual([])
    await user.click(card('Giant Shield'))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'h2', with: 'h0' } }])
  })

  test('a Decoy Trap, a Counterattack or another Dual Wield is never its partner', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      hand: hand(['dual-wield', 'decoy-trap', 'counterattack', 'dual-wield', 'burgle']),
    })
    act(() => t.room.push(room('Fox', game)))
    await user.click(screen.getAllByRole('button', { name: new RegExp(`^${DW},`) })[0])
    for (const name of [nameOf('cancel'), CA]) {
      await user.click(card(name))
      expect(screen.getByRole('alert')).toHaveTextContent(`${DW} can’t be played with a ${name}.`)
    }
    await user.click(screen.getAllByRole('button', { name: new RegExp(`^${DW},`) })[1])
    expect(screen.getByRole('alert')).toHaveTextContent(`${DW} can’t be played with a ${DW}.`)
    expect(sent(t)).toEqual([])
    await user.click(card('Burgle'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('group', { name: `Burgle with ${DW}: pick a player.` })).toBeVisible()
  })

  test('a Dual Wield with no card it can double is played alone', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'fox', {
      hand: hand(['dual-wield', 'decoy-trap', 'counterattack']),
    })
    act(() => t.room.push(room('Fox', game)))
    await user.click(card(DW))
    expect(sent(t)).toEqual([{ action: { type: 'play', cardId: 'h0' } }])
  })

  test('the seat a card hits gets a Counterattack button that sends a counter', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const played = { seat: 'fox', card: { id: 'c90', kind: 'burgle' }, target: 'owl' }
    const game = fakeGame(['fox', 'owl', 'cat'], 'owl', {
      hand: hand(['counterattack', 'decoy-trap', 'burn']),
      phase: { kind: 'window', played, alibis: [], deadline: 1234 + 5_000 },
      log: [{ at: 1, type: 'play', ...played }],
    })
    act(() => t.room.push(room('Owl', game)))
    const panel = screen.getByRole('region', { name: /played Burgle/ })
    const counter = within(panel).getByRole('button', {
      name: `Play ${CA}: turns Fox’s Burgle back on them`,
    })
    expect(within(panel).getAllByRole('button')).toHaveLength(2)
    await user.click(counter)
    expect(sent(t)).toEqual([{ action: { type: 'counter', cardId: 'h0' } }])
  })

  test('a Counterattack in the hand plays as one only for the seat the card hits', async () => {
    const t = setup({ action: async () => json({ version: 4 }) })
    const user = userEvent.setup()
    const played = { seat: 'fox', card: { id: 'c90', kind: 'burgle' }, target: 'owl' }
    const game = fakeGame(['fox', 'owl', 'cat'], 'cat', {
      hand: hand(['counterattack', 'burn']),
      phase: { kind: 'window', played, alibis: [], deadline: 1234 + 5_000 },
      log: [{ at: 1, type: 'play', ...played }],
    })
    act(() => t.room.push(room('Cat', game)))
    expect(
      within(screen.getByRole('region', { name: /played Burgle/ })).queryByRole('button'),
    ).not.toBeInTheDocument()
    await user.click(card(CA))
    expect(sent(t)).toEqual([])
  })

  test('seats show a skipped turn, No Retreat and an extra turn', () => {
    const t = setup()
    const game = fakeGame(['fox', 'owl', 'cat'], 'owl')
    game.seats[0] = { ...game.seats[0], extraTurns: 1 }
    game.seats[2] = { ...game.seats[2], skipNext: true, noDraw: true, turnPlays: 2 }
    act(() => t.room.push(room('Owl', game)))
    expect(
      screen.getByRole('group', { name: 'Fox, 8 cards, Their turn, Extra turn' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('group', { name: `Cat, 7 cards, ${nameOf('no-retreat')}, Skips turn` }),
    ).toBeInTheDocument()
  })
})
