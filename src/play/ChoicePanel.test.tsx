import { act, render, screen, within } from '@testing-library/react'
import { fakeGame, strikeOf } from '../test/fakeRoom'
import { ChoicePanel } from './ChoicePanel'
import type { ChoiceControls } from './useChoice'

const NAMES = { fox: 'Fox', owl: 'Owl', cat: 'Cat' }
const played = { seat: 'fox', card: { id: 'c90', kind: 'burn' }, target: 'owl' }

function controls(overrides: Partial<ChoiceControls> = {}): ChoiceControls {
  return {
    picked: [],
    spots: [],
    sending: false,
    sent: false,
    ready: false,
    error: null,
    toggle: vi.fn(),
    toggleSpot: vi.fn(),
    confirm: vi.fn(),
    pickRarity: vi.fn(),
    ...overrides,
  }
}

function burnGame(handSize = 7) {
  const cards = Array.from({ length: handSize }, (_, i) => ({ id: `c${i + 1}`, kind: 'burgle' }))
  return fakeGame(['fox', 'owl', 'cat'], 'owl', {
    hand: cards,
    phase: {
      kind: 'choice',
      played,
      strike: strikeOf(played),
      choices: [{ seat: 'owl', kind: 'cards', count: 3, own: false, answered: false }],
      mine: { kind: 'cards', count: 3, from: 'owl', cards },
      deadline: 15_000,
    },
  })
}

const picks = () =>
  within(screen.getByRole('group', { name: 'Cards to pick from' })).getAllByRole('button')
const confirm = () => screen.getByRole('button', { name: 'Confirm' })

afterEach(() => {
  vi.useRealTimers()
})

test('the countdown runs on the given clock, and at zero nothing can be picked', () => {
  vi.useFakeTimers()
  let now = 0
  render(
    <ChoicePanel
      game={burnGame()}
      names={NAMES}
      now={() => now}
      choice={controls({ ready: true, picked: ['c1', 'c2', 'c3'] })}
    />,
  )
  const timer = screen.getByRole('timer')
  expect(timer).toHaveTextContent('0:15')
  expect(timer).toHaveAccessibleName('Pick countdown, 15 seconds left')
  expect(confirm()).toBeEnabled()

  now = 13_500
  act(() => vi.advanceTimersByTime(250))
  expect(timer).toHaveTextContent('0:02')
  expect(picks()[0]).toBeEnabled()

  now = 15_000
  act(() => vi.advanceTimersByTime(250))
  expect(timer).toHaveTextContent('0:00')
  expect(confirm()).toBeDisabled()
  for (const button of picks()) expect(button).toBeDisabled()
})

test('a card to give up from your own hand gets a minute, shown as minutes and seconds', () => {
  vi.useFakeTimers()
  let now = 0
  const tax = { seat: 'fox', card: { id: 'c91', kind: 'city-tax' } }
  const cards = [{ id: 'c1', kind: 'burgle' }]
  const game = fakeGame(['fox', 'owl', 'cat'], 'owl', {
    hand: cards,
    phase: {
      kind: 'choice',
      played: tax,
      strike: strikeOf(tax),
      choices: [{ seat: 'owl', kind: 'cards', count: 1, own: true, answered: false }],
      mine: { kind: 'cards', count: 1, from: 'owl', cards },
      deadline: 60_000,
    },
  })
  render(<ChoicePanel game={game} names={NAMES} now={() => now} choice={controls()} />)
  const timer = screen.getByRole('timer')
  expect(timer).toHaveTextContent('1:00')
  expect(timer).toHaveAccessibleName('Pick countdown, 1 minute left')
  now = 47_500
  act(() => vi.advanceTimersByTime(250))
  expect(timer).toHaveTextContent('0:13')
  expect(timer).toHaveAccessibleName('Pick countdown, 13 seconds left')
})

test('a choice left only to away givers starts its bar full on the bot delay', () => {
  const tax = { seat: 'fox', card: { id: 'c91', kind: 'city-tax' } }
  const base = fakeGame(['fox', 'owl', 'cat'], 'fox')
  const game = {
    ...base,
    seats: base.seats.map((s) => (s.id === 'fox' ? s : { ...s, away: true })),
    phase: {
      kind: 'choice' as const,
      played: tax,
      strike: strikeOf(tax),
      choices: ['owl', 'cat'].map((seat) => ({
        seat,
        kind: 'cards' as const,
        count: 1,
        own: true,
        answered: false,
      })),
      deadline: 1_500,
    },
  }
  const { container } = render(<ChoicePanel game={game} names={NAMES} now={() => 0} />)
  const drain = container.querySelector<HTMLElement>('.window-bar > span')!
  expect(drain.style.getPropertyValue('--left')).toBe('1')
  expect(screen.getByRole('timer')).toHaveTextContent('0:02')
})

test('cards are toggle buttons that show the pick and hand presses to the controls', () => {
  const choice = controls({ picked: ['c2'] })
  render(<ChoicePanel game={burnGame()} names={NAMES} now={() => 0} choice={choice} />)
  expect(screen.getByRole('region')).toHaveAccessibleName('Pick 3 cards.')
  expect(picks().map((b) => b.getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
    'false',
    'false',
    'false',
    'false',
    'false',
  ])
  expect(screen.getByText('1 of 3 picked')).toBeInTheDocument()
  act(() => picks()[4].click())
  expect(choice.toggle).toHaveBeenCalledWith('c5')
  expect(confirm()).toBeDisabled()
})

test('a full pick marks the other cards as unavailable but leaves them pressable', () => {
  const { rerender } = render(
    <ChoicePanel
      game={burnGame()}
      names={NAMES}
      now={() => 0}
      choice={controls({ picked: ['c1', 'c2'] })}
    />,
  )
  for (const button of picks()) expect(button).not.toHaveAttribute('aria-disabled')

  rerender(
    <ChoicePanel
      game={burnGame()}
      names={NAMES}
      now={() => 0}
      choice={controls({ ready: true, picked: ['c1', 'c2', 'c3'] })}
    />,
  )
  expect(picks().map((b) => b.getAttribute('aria-disabled'))).toEqual([
    null,
    null,
    null,
    'true',
    'true',
    'true',
    'true',
  ])
  for (const button of picks()) expect(button).toBeEnabled()
})

test('a one-card pick is never full, since a press swaps the card', () => {
  const game = burnGame()
  if (game.phase.kind === 'choice' && game.phase.mine?.kind === 'cards') game.phase.mine.count = 1
  render(
    <ChoicePanel game={game} names={NAMES} now={() => 0} choice={controls({ picked: ['c1'] })} />,
  )
  for (const button of picks()) expect(button).not.toHaveAttribute('aria-disabled')
})

test('Confirm calls through only when the controls are ready', () => {
  const choice = controls({ ready: true, picked: ['c1', 'c2', 'c3'] })
  render(<ChoicePanel game={burnGame()} names={NAMES} now={() => 0} choice={choice} />)
  act(() => confirm().click())
  expect(choice.confirm).toHaveBeenCalledTimes(1)
})

test('a big hand is offered as small cards so it fits a phone', () => {
  render(<ChoicePanel game={burnGame(12)} names={NAMES} now={() => 0} choice={controls()} />)
  expect(picks()).toHaveLength(12)
  for (const button of picks()) expect(button).toHaveAttribute('data-size', 'small')
})

test('without controls, as for a watcher, it only says who is picking', () => {
  render(<ChoicePanel game={burnGame()} names={NAMES} now={() => 0} />)
  expect(screen.getByRole('region')).toHaveAccessibleName('Fox played Burn at you.')
  expect(screen.getByRole('region')).toHaveTextContent('Waiting for you to pick 3 cards…')
  expect(screen.queryByRole('button')).toBeNull()
})

test('nothing shows outside a choice', () => {
  const { container } = render(
    <ChoicePanel
      game={fakeGame(['fox', 'owl', 'cat'], 'owl')}
      names={NAMES}
      now={() => 0}
      choice={controls()}
    />,
  )
  expect(container).toBeEmptyDOMElement()
})

function lootGame(you = 'fox') {
  return fakeGame(['fox', 'owl', 'cat'], you, {
    phase: {
      kind: 'choice',
      played: { seat: 'fox', card: { id: 'c90', kind: 'looting-spree' }, target: 'owl' },
      strike: { seat: 'fox', target: 'owl' },
      choices: [{ seat: 'fox', kind: 'rarity', count: 1, own: false, answered: false }],
      ...(you === 'fox'
        ? {
            mine: {
              kind: 'rarity' as const,
              from: 'owl',
              options: ['common', 'rare', 'legendary'],
            },
          }
        : {}),
      deadline: 15_000,
    },
  })
}

test('a rarity pick offers the three rarities, and a press sends one', () => {
  const choice = controls()
  render(<ChoicePanel game={lootGame()} names={NAMES} now={() => 0} choice={choice} />)
  expect(screen.getByRole('region')).toHaveAccessibleName('Pick a rarity to loot from Owl’s hand.')
  const buttons = within(screen.getByRole('group', { name: 'Rarities' })).getAllByRole('button')
  expect(buttons.map((b) => b.textContent)).toEqual(['Common', 'Rare', 'Legendary'])
  act(() => buttons[2].click())
  expect(choice.pickRarity).toHaveBeenCalledWith('legendary')
  expect(screen.queryByRole('group', { name: 'Cards to pick from' })).toBeNull()
})

test('a sent or timed-out rarity pick turns the buttons off', () => {
  const { rerender } = render(
    <ChoicePanel game={lootGame()} names={NAMES} now={() => 0} choice={controls({ sent: true })} />,
  )
  expect(screen.getByText('Sent. Waiting for the cards to move…')).toBeInTheDocument()
  for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled()
  rerender(<ChoicePanel game={lootGame()} names={NAMES} now={() => 20_000} choice={controls()} />)
  for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled()
})

test('everyone else only hears that a rarity is being picked', () => {
  render(<ChoicePanel game={lootGame('owl')} names={NAMES} now={() => 0} choice={controls()} />)
  expect(screen.getByRole('region')).toHaveTextContent(
    'Waiting for Fox to pick a rarity to loot from your hand…',
  )
  expect(screen.queryByRole('button')).toBeNull()
})

function blindGame(viewer: string | null) {
  const burgle = { seat: 'owl', card: { id: 'c91', kind: 'burgle' }, target: 'fox' }
  return fakeGame(['fox', 'owl', 'cat'], viewer, {
    phase: {
      kind: 'choice',
      played: burgle,
      strike: strikeOf(burgle),
      choices: [{ seat: 'owl', kind: 'blind', count: 2, own: false, answered: false, from: 'fox' }],
      ...(viewer === 'owl'
        ? {
            mine: {
              kind: 'blind' as const,
              picks: [{ from: 'fox', count: 2, size: 9 }],
              discard: false,
            },
          }
        : {}),
      deadline: 15_000,
    },
  })
}

const backs = () =>
  within(screen.getByRole('group', { name: 'Fox’s face-down cards' })).getAllByRole('button')

test('a face-down pick shows one back per card, marks the places picked and locks at zero', () => {
  vi.useFakeTimers()
  let now = 0
  const toggleSpot = vi.fn()
  render(
    <ChoicePanel
      game={blindGame('owl')}
      names={NAMES}
      now={() => now}
      choice={controls({ spots: [[1, 7]], ready: true, toggleSpot })}
    />,
  )
  expect(screen.getByRole('region')).toHaveAccessibleName('Pick 2 cards from Fox’s hand.')
  expect(backs()).toHaveLength(9)
  expect(backs().map((b) => b.getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
    'false',
    'false',
    'false',
    'false',
    'false',
    'true',
    'false',
  ])
  // Full: the other places show they can't be added, but still take a press.
  expect(backs()[0]).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByText('2 of 2 picked')).toBeInTheDocument()
  act(() => backs()[4].click())
  expect(toggleSpot).toHaveBeenCalledWith(0, 4)
  expect(confirm()).toBeEnabled()

  now = 15_000
  act(() => vi.advanceTimersByTime(250))
  expect(confirm()).toBeDisabled()
  for (const back of backs()) expect(back).toBeDisabled()
})

test('everyone but the picker sees who is picking from whom, and no backs to press', () => {
  for (const [viewer, text] of [
    ['fox', 'Owl is picking from your hand…'],
    ['cat', 'Owl is picking from Fox’s hand…'],
    [null, 'Owl is picking from Fox’s hand…'],
  ] as const) {
    const { unmount } = render(<ChoicePanel game={blindGame(viewer)} names={NAMES} now={() => 0} />)
    expect(screen.getByRole('region')).toHaveTextContent(text)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    unmount()
  }
})
