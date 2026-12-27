import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import type { RoomSummary, RoomView } from '../live/index.js'
import { fakeDeps, fakeView } from '../test/fakeRoom'
import { POLL_ROOMS_MS } from './usePolled'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const refused = (code: string, status: number) => async () => json({ error: code }, status)
const heron: RoomSummary = {
  code: 'CDFGH',
  name: 'Heron’s room',
  host: 'Heron',
  seats: 3,
  playing: false,
}

type Routes = Record<string, (body: Record<string, unknown>) => Promise<Response>>

function open(routes: Routes, { token = null as string | null, path = '/r/cdfgh' } = {}) {
  window.history.replaceState(null, '', path)
  const t = fakeDeps(token)
  t.tokens.setNickname('Fox')
  const all: Routes = {
    rooms: async () => json({ rooms: [], full: false }),
    'rooms?code=CDFGH': async () => json(heron),
    ...routes,
  }
  t.fetchImpl.mockImplementation(async (input, init) => {
    const route = all[String(input).replace('/api/', '')]
    return route ? route(JSON.parse(String(init?.body ?? '{}'))) : json({}, 500)
  })
  const asked = (name: string) =>
    t.fetchImpl.mock.calls.filter(([input]) => String(input) === `/api/${name}`)
  render(<App connect={t.connect} />)
  return { ...t, asked, user: userEvent.setup() }
}

const joined = async () => json({ token: 'new', you: { id: 'fox', status: 'seated' }, version: 2 })

function viewIn(code: string, name: string): RoomView {
  const you = { id: 'fox', nickname: 'Fox', status: 'seated' as const }
  const people = [{ ...you, isHost: true, away: false }]
  return fakeView({
    room: { ...fakeView().room, id: code, code, name, people, hostId: 'fox' },
    you,
  })
}

afterEach(() => window.history.replaceState(null, '', '/'))

describe('opening a room’s link', () => {
  test('invites you, and joining puts the address back', async () => {
    const t = open({ join: joined })
    const button = await screen.findByRole('button', { name: 'Join Heron’s room' })
    expect(screen.getByText(/You’re invited to/)).toHaveTextContent(
      'You’re invited to Heron’s room3 of 6 seats taken',
    )
    expect(t.room.start).not.toHaveBeenCalled()
    await t.user.click(button)
    await waitFor(() => expect(t.tokens.get()).toBe('new'))
    expect(JSON.parse(String(t.asked('join')[0][1]?.body))).toEqual({
      nickname: 'Fox',
      code: 'CDFGH',
    })
    act(() => t.room.push(viewIn('CDFGH', 'Heron’s room')))
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  test.each([
    [{ ...heron, playing: true }, 'A game is on'],
    [{ ...heron, seats: 6 }, 'All 6 seats are taken'],
  ])('to watch: %j', async (room, line) => {
    open({ 'rooms?code=CDFGH': async () => json(room) })
    expect(await screen.findByRole('button', { name: 'Watch Heron’s room' })).toBeInTheDocument()
    expect(screen.getByText(line)).toBeInTheDocument()
  })

  test('of a room that isn’t open says so, and leads to the list', async () => {
    const t = open({ 'rooms?code=CDFGH': refused('room-not-open', 404) })
    const shown = await screen.findByRole('heading', { name: 'This room isn’t open' })
    await waitFor(() => expect(shown).toHaveFocus())
    await t.user.click(screen.getByRole('button', { name: 'See public rooms' }))
    expect(await screen.findByRole('heading', { name: 'No public rooms yet' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  test('of a room that closes as you join says so', async () => {
    let closed = false
    const t = open({
      'rooms?code=CDFGH': async () =>
        closed ? json({ error: 'room-not-open' }, 404) : json(heron),
      join: async () => {
        closed = true
        return json({ error: 'room-not-open' }, 404)
      },
    })
    await t.user.click(await screen.findByRole('button', { name: 'Join Heron’s room' }))
    expect(await screen.findByRole('heading', { name: 'This room isn’t open' })).toBeInTheDocument()
  })

  test('keeps the invitation while the connection is lost', async () => {
    vi.useFakeTimers()
    try {
      let up = true
      open({
        'rooms?code=CDFGH': async () => {
          if (!up) throw new TypeError('Failed to fetch')
          return json(heron)
        },
      })
      const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
      await later(0)
      up = false
      await later(3 * POLL_ROOMS_MS)
      expect(screen.getByRole('button', { name: 'Join Heron’s room' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  test('with no connection can be tried again', async () => {
    let up = false
    const t = open({
      'rooms?code=CDFGH': async () => {
        if (!up) throw new TypeError('Failed to fetch')
        return json(heron)
      },
    })
    const again = await screen.findByRole('button', { name: 'Try again' })
    up = true
    await t.user.click(again)
    expect(await screen.findByRole('button', { name: 'Join Heron’s room' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Your nickname' })).toHaveFocus(),
    )
  })

  test('asks for a nickname, and for another when it is taken', async () => {
    const t = open({ join: refused('nickname-taken', 409) })
    const button = await screen.findByRole('button', { name: 'Join Heron’s room' })
    const box = screen.getByRole('textbox', { name: 'Your nickname' })
    await t.user.clear(box)
    await t.user.click(button)
    expect(box).toHaveFocus()
    expect(box).toHaveAccessibleDescription('Type a nickname first.')
    await t.user.type(box, 'Owl{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Pick another nickname' })
    expect(dialog).toHaveTextContent('Someone in Heron’s room is already called Owl.')
  })
})

describe('opening a link while in a room', () => {
  async function inMine(routes: Routes) {
    const t = open(routes, { token: 'old' })
    act(() => t.room.push(viewIn('KTRWM', 'Fox’s room')))
    return t
  }

  test('to the room you are in just opens it', async () => {
    const t = open({}, { token: 'old' })
    act(() => t.room.push(viewIn('CDFGH', 'Heron’s room')))
    expect(screen.getByRole('heading', { name: /^Lobby:/ })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(t.asked('rooms?code=CDFGH')).toHaveLength(0)
  })

  test('to another asks first, and staying changes nothing', async () => {
    const t = await inMine({})
    const dialog = await screen.findByRole('dialog', { name: 'Leave Fox’s room?' })
    expect(dialog).toHaveAccessibleDescription(
      'You can be in one room at a time. Joining Heron’s room gives up your seat here, and Heron’s room has 3 of 6 seats taken.',
    )
    expect(document.querySelector('.behind')).toHaveAttribute('inert')
    const stay = within(dialog).getByRole('button', { name: 'Stay here' })
    await waitFor(() => expect(stay).toHaveFocus())
    await t.user.click(stay)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector('.behind')).not.toHaveAttribute('inert')
    expect(window.location.pathname).toBe('/')
    expect(t.tokens.get()).toBe('old')
  })

  test('leaving for it joins there, then leaves here', async () => {
    const t = await inMine({ join: joined, leave: async () => json({ version: 9 }) })
    await t.user.click(await screen.findByRole('button', { name: 'Leave and join' }))
    await waitFor(() => expect(t.asked('leave')).toHaveLength(1))
    expect(new Headers(t.asked('leave')[0][1]?.headers).get('authorization')).toBe('Bearer old')
    expect(t.tokens.get()).toBe('new')
    act(() => t.room.push(viewIn('CDFGH', 'Heron’s room')))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Heron’s room' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  test('a nickname taken there keeps your seat here', async () => {
    const t = await inMine({ join: refused('nickname-taken', 409) })
    await t.user.click(await screen.findByRole('button', { name: 'Leave and join' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pick another nickname' })
    await t.user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(t.tokens.get()).toBe('old')
    expect(t.asked('leave')).toHaveLength(0)
  })

  test('one that closes as you press says so', async () => {
    let closed = false
    const t = await inMine({
      'rooms?code=CDFGH': async () =>
        closed ? json({ error: 'room-not-open' }, 404) : json(heron),
      join: async () => {
        closed = true
        return json({ error: 'room-not-open' }, 404)
      },
    })
    await t.user.click(await screen.findByRole('button', { name: 'Leave and join' }))
    const dialog = await screen.findByRole('dialog', { name: 'That room isn’t open' })
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Stay here' })).toHaveFocus(),
    )
    expect(t.tokens.get()).toBe('old')
  })

  test('to a closed one says so and leaves you where you are', async () => {
    const t = await inMine({ 'rooms?code=CDFGH': refused('room-not-open', 404) })
    const dialog = await screen.findByRole('dialog', { name: 'That room isn’t open' })
    await t.user.click(within(dialog).getByRole('button', { name: 'Stay here' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Fox’s room' })).toBeInTheDocument()
  })
})
