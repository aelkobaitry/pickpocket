import { act, render, screen, within } from '@testing-library/react'
import { fakeGame } from '../test/fakeRoom'
import { ChoicePanel } from './ChoicePanel'
import type { ChoiceControls } from './useChoice'

const NAMES = { fox: 'Fox', owl: 'Owl', cat: 'Cat' }
const played = { seat: 'fox', card: { id: 'c90', kind: 'torch' }, target: 'owl' }

function controls(overrides: Partial<ChoiceControls> = {}): ChoiceControls {
  return {
    picked: [],
    sending: false,
    sent: false,
    ready: false,
    error: null,
    toggle: vi.fn(),
    confirm: vi.fn(),
    ...overrides,
  }
}

function burnGame(handSize = 7) {
  const cards = Array.from({ length: handSize }, (_, i) => ({ id: `c${i + 1}`, kind: 'snatch' }))
  return fakeGame(['fox', 'owl', 'cat'], 'owl', {
    hand: cards,
    phase: {
      kind: 'choice',
      played,
      choices: [{ seat: 'owl', count: 3, answered: false }],
      mine: { count: 3, from: 'owl', cards },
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

test('cards are toggle buttons that show the pick and hand presses to the controls', () => {
  const choice = controls({ picked: ['c2'] })
  render(<ChoicePanel game={burnGame()} names={NAMES} now={() => 0} choice={choice} />)
  expect(screen.getByRole('region')).toHaveAccessibleName('Pick 3 cards to burn.')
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
  if (game.phase.kind === 'choice' && game.phase.mine) game.phase.mine.count = 1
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
  expect(screen.getByRole('region')).toHaveAccessibleName('Fox played Torch at you.')
  expect(screen.getByRole('region')).toHaveTextContent('Waiting for you to pick 3 cards to burn…')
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
