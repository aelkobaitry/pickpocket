import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { RoomSummary } from '../live/index.js'
import { RoomProvider } from '../room/RoomProvider'
import { fakeDeps } from '../test/fakeRoom'
import { RoomsScreen } from './RoomsScreen'
import { POLL_ROOMS_MS } from './usePolled'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const refused = (code: string, status: number) => async () => json({ error: code }, status)

function room(by: string, seats: number, playing = false): RoomSummary {
  return { code: `${by}-code`, name: `${by}’s room`, host: by, seats, playing }
}

type Routes = Record<string, (body: Record<string, unknown>) => Promise<Response>>

function open(routes: Routes, nickname: string | null = 'Fox') {
  const t = fakeDeps()
  if (nickname) t.tokens.setNickname(nickname)
  t.fetchImpl.mockImplementation(async (input, init) => {
    const route = routes[String(input).replace('/api/', '')]
    return route ? route(JSON.parse(String(init?.body ?? '{}'))) : json({}, 500)
  })
  const asked = (path: string) =>
    t.fetchImpl.mock.calls
      .filter(([input]) => String(input) === `/api/${path}`)
      .map(([, init]) => JSON.parse(String(init?.body ?? '{}')))
  render(
    <RoomProvider connect={t.connect}>
      <RoomsScreen />
    </RoomProvider>,
  )
  return { ...t, asked }
}

const listOf =
  (rooms: RoomSummary[], full = false) =>
  async () =>
    json({ rooms, full })
const nicknameBox = () => screen.getByRole('textbox', { name: 'Your nickname' })
const row = (name: RegExp | string) => screen.findByRole('button', { name })

describe('the list', () => {
  test('open rooms come first, then those you can only watch', async () => {
    open({ rooms: listOf([room('Heron', 5), room('Otter', 6), room('Lynx', 3, true)]) })
    const joinable = await screen.findByRole('region', { name: 'Open rooms' })
    expect(within(joinable).getAllByRole('button')).toHaveLength(1)
    expect(joinable).toHaveTextContent('Heron’s roomHost: Heron5 of 6Join')
    expect(joinable.querySelectorAll('.room-pips [data-taken]')).toHaveLength(5)
    const watched = screen.getByRole('region', { name: 'Playing or full' })
    const rows = within(watched).getAllByRole('button')
    expect(rows.map((el) => el.getAttribute('aria-label'))).toEqual([
      'Watch Otter’s room, host Otter, 6 of 6 seats taken',
      'Watch Lynx’s room, host Lynx, 3 of 6 seats taken, a game is on',
    ])
    expect(rows[0]).toHaveTextContent('6 of 6Watch')
    expect(rows[1]).toHaveTextContent('Game onWatch')
  })

  test('a heading with no rooms under it is left out', async () => {
    open({ rooms: listOf([room('Lynx', 3, true)]) })
    expect(await screen.findByRole('heading', { name: 'Playing or full' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Open rooms' })).not.toBeInTheDocument()
  })

  test('no rooms', async () => {
    open({ rooms: listOf([]) })
    expect(screen.getByRole('status')).toHaveTextContent('Looking for rooms…')
    expect(await screen.findByRole('heading', { name: 'No public rooms yet' })).toBeInTheDocument()
  })

  test('20 rooms: no more can be made, but one can still be joined', async () => {
    const t = open({
      rooms: listOf([room('Heron', 5)], true),
      join: refused('nickname-taken', 409),
    })
    const user = userEvent.setup()
    expect(await screen.findByText(/^20 rooms are open/)).toBeInTheDocument()
    const create = screen.getByRole('button', { name: 'Create room' })
    expect(create).toHaveAttribute('aria-disabled', 'true')
    expect(create).toHaveAccessibleDescription(/^20 rooms are open/)
    await user.click(create)
    expect(t.asked('create')).toHaveLength(0)
    await user.click(await row(/^Join Heron/))
    expect(t.asked('join')).toHaveLength(1)
  })
})

describe('keeping the list fresh', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  const settle = () => act(() => vi.advanceTimersByTimeAsync(0))
  const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const show = (state: DocumentVisibilityState) => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
  }

  test('asks every few seconds, and only while the page shows', async () => {
    const t = open({ rooms: listOf([]) })
    await settle()
    expect(t.asked('rooms')).toHaveLength(1)
    await later(POLL_ROOMS_MS - 1)
    expect(t.asked('rooms')).toHaveLength(1)
    await later(1)
    expect(t.asked('rooms')).toHaveLength(2)

    show('hidden')
    await later(10 * POLL_ROOMS_MS)
    expect(t.asked('rooms')).toHaveLength(2)
    show('visible')
    await settle()
    expect(t.asked('rooms')).toHaveLength(3)
    await later(POLL_ROOMS_MS)
    expect(t.asked('rooms')).toHaveLength(4)
  })

  test('a request on its way when the page hides starts no new wait', async () => {
    let answer!: (response: Response) => void
    const t = open({ rooms: () => new Promise((resolve) => (answer = resolve)) })
    show('hidden')
    answer(json({ rooms: [], full: false }))
    await later(10 * POLL_ROOMS_MS)
    expect(t.asked('rooms')).toHaveLength(1)
  })

  test('opened in a hidden tab, it waits until the page shows', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const t = open({ rooms: listOf([]) })
    await later(10 * POLL_ROOMS_MS)
    expect(t.asked('rooms')).toHaveLength(0)
    show('visible')
    await settle()
    expect(t.asked('rooms')).toHaveLength(1)
  })

  test('coming back mid-wait starts one wait, not a second beside it', async () => {
    const t = open({ rooms: listOf([]) })
    await settle()
    show('visible')
    await settle()
    expect(t.asked('rooms')).toHaveLength(2)
    await later(POLL_ROOMS_MS)
    expect(t.asked('rooms')).toHaveLength(3)
  })

  test('a room found closed is asked about again when an older answer is on its way', async () => {
    const answers: ((response: Response) => void)[] = []
    const t = open({
      rooms: () => new Promise((resolve) => answers.push(resolve)),
      join: refused('room-not-open', 404),
    })
    const heron = json({ rooms: [room('Heron', 5)], full: false })
    answers[0](heron.clone())
    await settle()
    await later(POLL_ROOMS_MS)
    fireEvent.click(screen.getByRole('button', { name: /^Join Heron/ }))
    await settle()
    expect(screen.getByText('That room just closed.')).toBeInTheDocument()
    expect(t.asked('rooms')).toHaveLength(2)
    answers[1](heron)
    await settle()
    expect(t.asked('rooms')).toHaveLength(3)
    answers[2](json({ rooms: [], full: false }))
    await settle()
    expect(screen.getByRole('heading', { name: 'No public rooms yet' })).toBeInTheDocument()
  })

  test('nothing is asked once the screen is gone', async () => {
    const t = open({ rooms: listOf([]) })
    await settle()
    cleanup()
    await later(10 * POLL_ROOMS_MS)
    expect(t.asked('rooms')).toHaveLength(1)
  })

  test('one missed answer keeps the list, two in a row say so, and the next brings it back', async () => {
    let up = true
    open({
      rooms: async () => {
        if (!up) throw new TypeError('Failed to fetch')
        return json({ rooms: [room('Heron', 5)], full: false })
      },
    })
    await settle()
    up = false
    await later(POLL_ROOMS_MS)
    expect(screen.getByRole('button', { name: /^Join Heron/ })).toBeInTheDocument()
    await later(POLL_ROOMS_MS)
    expect(screen.getByRole('status')).toHaveTextContent('Can’t reach the rooms.')
    expect(screen.queryByRole('button', { name: /^Join Heron/ })).not.toBeInTheDocument()
    up = true
    await later(POLL_ROOMS_MS)
    expect(screen.getByRole('button', { name: /^Join Heron/ })).toBeInTheDocument()
  })
})

test('with no connection from the start, Try again asks at once', async () => {
  let answer!: (response: Response) => void
  let tries = 0
  open({
    rooms: () => {
      if (++tries === 1) return Promise.reject(new TypeError('Failed to fetch'))
      return new Promise((resolve) => (answer = resolve))
    },
  })
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Try again' }))
  const trying = screen.getByRole('button', { name: 'Trying again…' })
  expect(trying).toHaveAttribute('aria-disabled', 'true')
  await user.click(trying)
  expect(tries).toBe(2)
  await act(async () => answer(json({ rooms: [room('Heron', 5)], full: false })))
  expect(await row(/^Join Heron/)).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Rooms' })).toHaveFocus()
})

test('a page in place of an answer counts as no answer', async () => {
  open({ rooms: async () => new Response('<!doctype html>') })
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

describe('the nickname', () => {
  test('is filled in with the last one', () => {
    open({ rooms: listOf([]) }, 'Owl')
    expect(nicknameBox()).toHaveValue('Owl')
  })

  test.each([
    ['Create room', 'Create room'],
    ['a room', /^Join Heron/],
  ])('is asked for before %s', async (_what, button) => {
    const t = open({ rooms: listOf([room('Heron', 5)]) }, null)
    const user = userEvent.setup()
    await user.click(await row(button))
    expect(nicknameBox()).toHaveFocus()
    expect(nicknameBox()).toBeInvalid()
    expect(nicknameBox()).toHaveAccessibleDescription('Type a nickname first.')
    expect(t.asked('create').concat(t.asked('join'))).toHaveLength(0)
    await user.type(nicknameBox(), 'F')
    expect(nicknameBox()).toBeValid()
  })

  test('Enter in its box makes no room, it only puts the keyboard away', async () => {
    const t = open({ rooms: listOf([]) }, null)
    const user = userEvent.setup()
    await user.type(nicknameBox(), 'Fox{Enter}')
    expect(nicknameBox()).not.toHaveFocus()
    expect(t.asked('create')).toHaveLength(0)
  })
})

describe('creating a room', () => {
  async function askWho(create: Routes['create'], full = false) {
    const t = open({ rooms: listOf([room('Heron', 5)], full), create })
    const user = userEvent.setup()
    await row(/^Join Heron/)
    const opener = screen.getByRole('button', { name: 'Create room' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Create a room' })
    const send = () => user.click(within(dialog).getByRole('button', { name: 'Create room' }))
    return { ...t, user, opener, dialog, send }
  }
  const made = () => json({ token: 'tok', you: { id: 'fox', status: 'seated' }, version: 1 })

  test('asks who can join, public first, and says what it will be called', async () => {
    const t = await askWho(async () => made())
    expect(t.dialog).toHaveAccessibleDescription('It’s called Fox’s room.')
    expect(screen.getByRole('radio', { name: /^Public/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /^Public/ })).toHaveFocus()
    expect(document.querySelector('main')).toHaveAttribute('inert')
    await t.send()
    expect(t.asked('create')).toEqual([{ nickname: 'Fox', isPublic: true }])
    expect(t.tokens.get()).toBe('tok')
    expect(t.tokens.nickname()).toBe('Fox')
  })

  test('private, sent once and not to be called back', async () => {
    let answer!: (response: Response) => void
    const t = await askWho(() => new Promise((resolve) => (answer = resolve)))
    await t.user.click(screen.getByRole('radio', { name: /^Private/ }))
    await t.send()
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Creating…' }))
    await t.user.keyboard('{Escape}')
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Cancel' }))
    expect(t.dialog).toBeInTheDocument()
    expect(t.asked('create')).toEqual([{ nickname: 'Fox', isPublic: false }])
    await act(async () => answer(made()))
    expect(t.tokens.get()).toBe('tok')
  })

  test('Cancel makes nothing and goes back to the button', async () => {
    const t = await askWho(async () => made())
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Cancel' }))
    expect(t.dialog).not.toBeInTheDocument()
    expect(t.opener).toHaveFocus()
    expect(t.asked('create')).toHaveLength(0)
  })

  test('one more than 20 is refused in the same words', async () => {
    const t = await askWho(refused('too-many-rooms', 409))
    await t.send()
    expect(await screen.findByText(/^20 rooms are open/)).toBeInTheDocument()
    expect(t.dialog).not.toBeInTheDocument()
    expect(t.opener).toHaveAttribute('aria-disabled', 'true')
  })

  test('a server that can’t be reached is said there, and it works again', async () => {
    const t = await askWho(() => Promise.reject(new TypeError('Failed to fetch')))
    await t.send()
    expect(await within(t.dialog).findByText(/^Can’t reach the table/)).toBeInTheDocument()
    await t.send()
    expect(t.asked('create')).toHaveLength(2)
  })
})

describe('joining a room', () => {
  test('sends its code, and says which one is being joined', async () => {
    let answer!: (response: Response) => void
    const t = open({
      rooms: listOf([room('Heron', 5), room('Otter', 2)]),
      join: () => new Promise((resolve) => (answer = resolve)),
    })
    const user = userEvent.setup()
    await user.click(await row(/^Join Heron/))
    expect(await row(/^Join Heron/)).toHaveTextContent('Joining')
    await user.click(await row(/^Join Otter/))
    expect(t.asked('join')).toEqual([{ nickname: 'Fox', code: 'Heron-code' }])
    await act(async () =>
      answer(json({ token: 'tok', you: { id: 'fox', status: 'seated' }, version: 7 })),
    )
    expect(t.tokens.get()).toBe('tok')
  })

  test('one that closed says so and leaves the list', async () => {
    let rooms = [room('Heron', 5), room('Otter', 2)]
    open({
      rooms: async () => json({ rooms, full: false }),
      join: async () => {
        rooms = [room('Otter', 2)]
        return json({ error: 'room-not-open' }, 404)
      },
    })
    const user = userEvent.setup()
    await user.click(await row(/^Join Heron/))
    const shown = await screen.findByText('That room just closed.')
    await waitFor(() => expect(shown).toHaveFocus())
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /^Join Heron/ })).not.toBeInTheDocument(),
    )
    expect(await row(/^Join Otter/)).toBeInTheDocument()
  })

  test('a failed join is said above the list', async () => {
    open({ rooms: listOf([room('Heron', 5)]), join: refused('busy', 503) })
    const user = userEvent.setup()
    await user.click(await row(/^Join Heron/))
    const shown = await screen.findByText('The table is busy. Try again in a moment.')
    await waitFor(() => expect(shown).toHaveFocus())
    expect(await row(/^Join Heron/)).not.toHaveAttribute('aria-disabled')
  })
})

describe('a nickname someone in the room already has', () => {
  async function askAnother(join: Routes['join']) {
    const t = open({ rooms: listOf([room('Heron', 5)]), join })
    const user = userEvent.setup()
    await user.click(await row(/^Join Heron/))
    const dialog = await screen.findByRole('dialog', { name: 'Pick another nickname' })
    const box = within(dialog).getByRole('textbox', { name: 'Your nickname' })
    return { ...t, user, dialog, box }
  }

  test('asks for another and joins with it', async () => {
    const t = await askAnother(async ({ nickname }) =>
      nickname === 'Elk'
        ? json({ token: 'tok', you: { id: 'elk', status: 'seated' }, version: 7 })
        : json({ error: 'nickname-taken' }, 409),
    )
    expect(t.dialog).toHaveAccessibleDescription('Someone in Heron’s room is already called Fox.')
    expect(document.querySelector('main')).toHaveAttribute('inert')
    await waitFor(() => expect(t.box).toHaveFocus())
    expect(t.box).toHaveValue('Fox')
    await t.user.clear(t.box)
    await t.user.type(t.box, 'Owl{Enter}')
    await waitFor(() =>
      expect(t.dialog).toHaveTextContent('Someone in Heron’s room is already called Owl.'),
    )
    await t.user.clear(t.box)
    await t.user.type(t.box, 'Elk')
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Join' }))
    await waitFor(() => expect(t.tokens.get()).toBe('tok'))
    expect(t.tokens.nickname()).toBe('Elk')
    expect(t.asked('join').map((body) => body.nickname)).toEqual(['Fox', 'Owl', 'Elk'])
  })

  test.each(['Cancel', 'Escape', 'outside'])('%s goes back to the row', async (way) => {
    const { user, dialog } = await askAnother(refused('nickname-taken', 409))
    if (way === 'Cancel') await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    else if (way === 'Escape') await user.keyboard('{Escape}')
    else await user.click(document.querySelector('.dialog-back')!)
    expect(dialog).not.toBeInTheDocument()
    expect(document.querySelector('main')).not.toHaveAttribute('inert')
    expect(await row(/^Join Heron/)).toHaveFocus()
    expect(nicknameBox()).toHaveValue('Fox')
  })

  test('a press that starts inside and ends outside keeps it open', async () => {
    const { dialog, box } = await askAnother(refused('nickname-taken', 409))
    const back = document.querySelector('.dialog-back')!
    fireEvent.pointerDown(box)
    fireEvent.click(back)
    expect(dialog).toBeInTheDocument()
  })

  test('a join on its way can’t be called back', async () => {
    let first = true
    const t = await askAnother(() => {
      if (!first) return new Promise(() => {})
      first = false
      return Promise.resolve(json({ error: 'nickname-taken' }, 409))
    })
    await t.user.type(t.box, '2{Enter}')
    expect(within(t.dialog).getByRole('button', { name: 'Joining…' })).toBeInTheDocument()
    await t.user.keyboard('{Escape}')
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Cancel' }))
    await t.user.click(document.querySelector('.dialog-back')!)
    expect(t.dialog).toBeInTheDocument()
    expect(t.asked('join')).toHaveLength(2)
  })

  test('waits until How to play is closed', async () => {
    let answer!: (response: Response) => void
    open({
      rooms: listOf([room('Heron', 5)]),
      join: () => new Promise((resolve) => (answer = resolve)),
    })
    const user = userEvent.setup()
    await user.click(await row(/^Join Heron/))
    await user.click(screen.getByRole('button', { name: 'How to play' }))
    await act(async () => answer(json({ error: 'nickname-taken' }, 409)))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('dialog', { name: 'Pick another nickname' })).toBeInTheDocument()
  })

  test('an empty nickname is asked for again', async () => {
    const t = await askAnother(refused('nickname-taken', 409))
    await t.user.clear(t.box)
    await t.user.click(within(t.dialog).getByRole('button', { name: 'Join' }))
    expect(t.box).toHaveAccessibleDescription('Type a nickname first.')
    expect(t.asked('join')).toHaveLength(1)
  })

  test('a room that closes meanwhile takes the dialog away and says so', async () => {
    let closed = false
    const t = await askAnother(async () =>
      closed ? json({ error: 'room-not-open' }, 404) : json({ error: 'nickname-taken' }, 409),
    )
    closed = true
    await t.user.type(t.box, '2{Enter}')
    const shown = await screen.findByText('That room just closed.')
    await waitFor(() => expect(shown).toHaveFocus())
    expect(t.dialog).not.toBeInTheDocument()
  })

  test('any other failure stays in the dialog', async () => {
    let busy = false
    const t = await askAnother(async () =>
      busy ? json({ error: 'busy' }, 503) : json({ error: 'nickname-taken' }, 409),
    )
    busy = true
    await t.user.type(t.box, '2{Enter}')
    expect(await within(t.dialog).findByText(/^The table is busy/)).toBeInTheDocument()
    expect(t.box).toHaveValue('Fox2')
  })
})

describe('a code', () => {
  async function askCode(routes: Routes) {
    const t = open({ rooms: listOf([room('Heron', 5)]), ...routes })
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'Enter code' })
    await user.click(button)
    const dialog = screen.getByRole('dialog', { name: 'Enter a code' })
    return { ...t, user, button, box: within(dialog).getByRole('textbox', { name: 'Code' }) }
  }
  const found = (answer: RoomSummary) => ({ 'rooms?code=KTRWM': async () => json(answer) })

  test('opens its room, in any case and with spaces', async () => {
    const t = await askCode({
      ...found(room('Owl', 2)),
      join: async () => json({ token: 'tok', you: { id: 'fox', status: 'seated' }, version: 2 }),
    })
    expect(t.box).toHaveFocus()
    await t.user.type(t.box, 'kt rwm{Enter}')
    await waitFor(() => expect(t.tokens.get()).toBe('tok'))
    expect(t.asked('join')).toEqual([{ nickname: 'Fox', code: 'Owl-code' }])
  })

  test('needs a nickname first', async () => {
    open({ rooms: listOf([]) }, null)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Enter code' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(nicknameBox()).toHaveFocus()
    expect(nicknameBox()).toHaveAccessibleDescription('Type a nickname first.')
  })

  test('that opens no room keeps what was typed', async () => {
    const t = await askCode({ 'rooms?code=KTRWN': refused('room-not-open', 404) })
    await t.user.click(screen.getByRole('button', { name: 'Join' }))
    expect(t.box).toHaveAccessibleDescription('Type the code first.')
    await t.user.type(t.box, 'ktrwn{Enter}')
    await waitFor(() =>
      expect(t.box).toHaveAccessibleDescription(
        'No open room has the code KTRWN. Check the letters, or the room may have closed.',
      ),
    )
    expect(t.box).toHaveValue('ktrwn')
    expect(t.box).toBeInvalid()
    await t.user.type(t.box, '{Backspace}')
    expect(t.box).toBeValid()
    await t.user.keyboard('{Escape}')
    expect(t.button).toHaveFocus()
  })

  test('of a room that closes at the last moment says the same', async () => {
    const t = await askCode({ ...found(room('Owl', 2)), join: refused('room-not-open', 404) })
    await t.user.type(t.box, 'ktrwm{Enter}')
    await waitFor(() =>
      expect(t.box).toHaveAccessibleDescription(/^No open room has the code KTRWM/),
    )
  })

  test('is still there when the room closes while another nickname is asked for', async () => {
    let closed = false
    const t = await askCode({
      ...found(room('Owl', 2)),
      join: async () =>
        closed ? json({ error: 'room-not-open' }, 404) : json({ error: 'nickname-taken' }, 409),
    })
    await t.user.type(t.box, 'ktrwm{Enter}')
    const taken = await screen.findByRole('dialog', { name: 'Pick another nickname' })
    closed = true
    await t.user.click(within(taken).getByRole('button', { name: 'Join' }))
    const box = await screen.findByRole('textbox', { name: 'Code' })
    expect(box).toHaveValue('ktrwm')
    expect(box).toHaveAccessibleDescription(/^No open room has the code KTRWM/)
  })

  test('that can’t be asked about says why, and works again', async () => {
    const t = await askCode({ 'rooms?code=KTRWM': refused('busy', 503) })
    await t.user.type(t.box, 'ktrwm{Enter}')
    await waitFor(() => expect(t.box).toHaveAccessibleDescription(/^The table is busy/))
    expect(screen.getByRole('button', { name: 'Join' })).not.toHaveAttribute('aria-disabled')
  })

  test('of a room where the nickname is taken asks for another, naming the room', async () => {
    const t = await askCode({ ...found(room('Owl', 2)), join: refused('nickname-taken', 409) })
    await t.user.type(t.box, 'ktrwm{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Pick another nickname' })
    expect(dialog).toHaveTextContent('Someone in Owl’s room is already called Fox.')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await t.user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(t.button).toHaveFocus()
    await t.user.click(t.button)
    expect(screen.getByRole('dialog', { name: 'Enter a code' })).toBeInTheDocument()
  })

  test('still opens a room when there can be no more', async () => {
    open({ rooms: listOf([room('Heron', 5)], true) })
    const user = userEvent.setup()
    await screen.findByText(/^20 rooms are open/)
    await user.click(screen.getByRole('button', { name: 'Enter code' }))
    expect(screen.getByRole('dialog', { name: 'Enter a code' })).toBeInTheDocument()
  })
})
