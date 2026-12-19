import { act, fireEvent, render, screen } from '@testing-library/react'
import { CARD_DEFS } from '../game/index.js'
import { fakeGame } from '../test/fakeRoom'
import type { AlibiControls } from './useAlibi'
import { WindowPanel } from './WindowPanel'

const C = CARD_DEFS.find((d) => d.effect.type === 'cancel')!.name
const NAMES = { fox: 'Fox', owl: 'Owl', cat: 'Cat' }
const played = { seat: 'fox', card: { id: 'c90', kind: 'burn' }, target: 'cat' }

function controls(held: number): AlibiControls {
  return { held, sending: false, ready: true, error: null, play: vi.fn(), onCard: vi.fn() }
}

const game = () =>
  fakeGame(['fox', 'owl', 'cat'], 'owl', {
    phase: { kind: 'window', played, alibis: [], deadline: 7_000 },
  })

afterEach(() => {
  vi.useRealTimers()
})

test('the countdown runs on the given clock and stops the button at zero', () => {
  vi.useFakeTimers()
  let now = 0
  render(<WindowPanel game={game()} names={NAMES} now={() => now} alibi={controls(1)} />)
  const timer = screen.getByRole('timer')
  expect(timer).toHaveTextContent('0:07')
  expect(timer).toHaveAccessibleName(`${C} countdown, 7 seconds left`)
  expect(
    document.querySelector<HTMLElement>('.window-bar > span')!.style.getPropertyValue('--left'),
  ).toBe('1')

  now = 5_500
  act(() => vi.advanceTimersByTime(250))
  expect(timer).toHaveTextContent('0:02')
  expect(timer).toHaveAccessibleName(`${C} countdown, 2 seconds left`)
  expect(screen.getByRole('button')).toBeEnabled()

  now = 7_000
  act(() => vi.advanceTimersByTime(250))
  expect(timer).toHaveTextContent('0:00')
  expect(screen.getByRole('button')).toBeDisabled()
})

test('focus moves to the panel when the focused Decoy Trap button goes away', () => {
  const { rerender } = render(
    <WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(1)} />,
  )
  act(() => screen.getByRole('button').focus())
  rerender(<WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(0)} />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getByRole('region')).toHaveFocus()
})

test('focus still moves to the panel when the focused button is disabled, then goes away', () => {
  const { rerender } = render(
    <WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(1)} />,
  )
  const button = screen.getByRole('button')
  act(() => button.focus())
  rerender(
    <WindowPanel
      game={game()}
      names={NAMES}
      now={() => 0}
      alibi={{ ...controls(1), ready: false }}
    />,
  )
  expect(button).toBeDisabled()
  // A browser blurs a button as it is disabled, with nothing taking focus.
  fireEvent.blur(button, { relatedTarget: null })
  rerender(<WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(0)} />)
  expect(screen.getByRole('region')).toHaveFocus()
})

test('focus that moved on elsewhere is left there when the button goes away', () => {
  const { rerender } = render(
    <>
      <WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(1)} />
      <input aria-label="Elsewhere" />
    </>,
  )
  act(() => screen.getByRole('button').focus())
  act(() => screen.getByRole('textbox').focus())
  rerender(
    <>
      <WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(0)} />
      <input aria-label="Elsewhere" />
    </>,
  )
  expect(screen.getByRole('textbox')).toHaveFocus()
})

test('a button that never had focus leaves focus alone when it goes away', () => {
  const { rerender } = render(
    <WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(1)} />,
  )
  rerender(<WindowPanel game={game()} names={NAMES} now={() => 0} alibi={controls(0)} />)
  expect(document.body).toHaveFocus()
})

test('a button press calls play', () => {
  const alibi = controls(1)
  render(<WindowPanel game={game()} names={NAMES} now={() => 0} alibi={alibi} />)
  act(() => screen.getByRole('button').click())
  expect(alibi.play).toHaveBeenCalledTimes(1)
})

test('nothing shows outside a window', () => {
  const { container } = render(
    <WindowPanel
      game={fakeGame(['fox', 'owl', 'cat'], 'owl')}
      names={NAMES}
      now={() => 0}
      alibi={controls(1)}
    />,
  )
  expect(container).toBeEmptyDOMElement()
})
