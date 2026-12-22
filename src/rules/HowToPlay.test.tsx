import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import deckFile from '../../config/deck.json'
import App from '../App'
import { CARD_DEFS, DEFAULT_GAME_CONFIG } from '../game/index.js'
import { cardLabel } from '../table/cardLook'
import { fakeDeps, fakeView } from '../test/fakeRoom'
import { useHowToPlay } from './useHowToPlay'
import { DECK_BY_RARITY, STANDARD_DECK } from './standardDeck'
import { CARD_RULINGS, RULE_SECTIONS, duration, seconds } from './rulesText'

const COPIES: Record<string, number> = deckFile.cards
const IN_DECK = CARD_DEFS.filter((def) => COPIES[def.kind] > 0)
const SWITCHED_OFF = CARD_DEFS.filter((def) => COPIES[def.kind] === 0)

function Screen() {
  const rules = useHowToPlay()
  return (
    <>
      <main inert={rules.open}>
        {rules.button}
        <button type="button">Something else</button>
      </main>
      {rules.dialog}
    </>
  )
}

const openButton = () => screen.getByRole('button', { name: 'How to play' })
const dialog = () => screen.queryByRole('dialog', { name: 'How to play' })
const rulesBox = () => within(dialog()!).getByRole('region', { name: 'How to play' })

async function openDialog() {
  const user = userEvent.setup()
  render(<Screen />)
  await user.click(openButton())
  return user
}

test('the button opens the rules in a dialog, focus on its scroll box and the screen behind inert', async () => {
  render(<Screen />)
  expect(openButton()).toHaveAttribute('aria-haspopup', 'dialog')
  expect(openButton()).not.toHaveAttribute('aria-expanded')
  expect(dialog()).toBeNull()
  await userEvent.setup().click(openButton())
  expect(dialog()).toBeInTheDocument()
  expect(rulesBox()).toHaveFocus()
  expect(rulesBox()).toHaveAttribute('tabindex', '0')
  expect(rulesBox()).toHaveClass('rules-body')
  expect(dialog()).toHaveAttribute('aria-modal', 'true')
  expect(document.querySelector('main')).toHaveAttribute('inert')
  for (const section of RULE_SECTIONS) {
    expect(within(dialog()!).getByRole('heading', { name: section.title })).toBeInTheDocument()
  }
})

test('every card in the standard deck shows once, face up, under its rarity with its copies', async () => {
  await openDialog()
  const shown = [...dialog()!.querySelectorAll<HTMLElement>('li[data-kind]')]
  expect(shown.map((li) => li.dataset.kind).sort()).toEqual(IN_DECK.map((d) => d.kind).sort())
  for (const def of IN_DECK) {
    const list = within(dialog()!).getByRole('list', {
      name: `${def.rarity[0].toUpperCase()}${def.rarity.slice(1)} cards`,
    })
    const item = list.querySelector<HTMLElement>(`li[data-kind="${def.kind}"]`)!
    expect(item).not.toBeNull()
    const card = within(item).getByRole('img')
    expect(card).toHaveAccessibleName(cardLabel(def.kind))
    expect(card).toHaveAttribute('data-face', 'up')
    expect(card).toHaveAttribute('data-rarity', def.rarity)
    const copies = COPIES[def.kind]
    expect(item).toHaveTextContent(
      `${copies} ${copies === 1 ? 'copy' : 'copies'} in the standard deck`,
    )
    expect(item).toHaveTextContent(CARD_RULINGS[def.kind])
  }
  for (const def of SWITCHED_OFF) {
    expect(dialog()!.querySelector(`[data-kind="${def.kind}"]`)).toBeNull()
  }
  const total = IN_DECK.reduce((sum, def) => sum + COPIES[def.kind], 0)
  expect(dialog()).toHaveTextContent(`The standard deck holds ${total} cards.`)
})

test('the groups run common, rare, legendary and match the standard deck', () => {
  expect(DECK_BY_RARITY.map((group) => group.rarity)).toEqual(['common', 'rare', 'legendary'])
  expect(STANDARD_DECK.map((entry) => entry.def.kind)).toEqual(IN_DECK.map((def) => def.kind))
})

test('the rules give the game’s own times', () => {
  const text = RULE_SECTIONS.flatMap((section) => section.lines).join(' ')
  const { turnMs, firstTurnMs, windowMs, choiceMs, faceUpChoiceMs, ownChoiceMs } =
    DEFAULT_GAME_CONFIG
  expect(text).toContain(`A turn lasts ${seconds(turnMs)}.`)
  expect(text).toContain(`first turn of each game lasts ${duration(firstTurnMs)}`)
  expect(text).toContain(`opens a ${duration(windowMs)} window`)
  expect(text).toContain(`takes ${duration(choiceMs)}`)
  expect(text).toContain(`gives you ${duration(faceUpChoiceMs)} to pick`)
  expect(text).toContain(`gives you ${duration(ownChoiceMs)} to choose`)
  expect(text).toContain(
    `An extra play in a turn (after Adrenaline Rush, say) gets the usual ${seconds(turnMs)}.`,
  )
  expect(duration(7_000)).toBe('7 seconds')
  expect(duration(60_000)).toBe('1 minute')
  expect(duration(120_000)).toBe('2 minutes')
})

test('the rules carry the rulings the README has beyond the card list', () => {
  const text = RULE_SECTIONS.flatMap((section) => section.lines).join(' ')
  expect(text).toContain('The rest of the deck sits out that game.')
  expect(text).toContain('A Decoy Trap can cancel another Decoy Trap or a Counterattack too.')
  expect(text).toContain('your turns and picks are made for you')
  expect(text).toContain('If an extra play runs out, your turn just ends.')
  expect(text).toContain('Letting a pick from your own hand run out marks you away')
  expect(text).toContain('Tap or click the discard pile')
})

test('Escape closes it and focus goes back to the button', async () => {
  const user = await openDialog()
  await user.keyboard('{Escape}')
  expect(dialog()).toBeNull()
  expect(openButton()).toHaveFocus()
  expect(document.querySelector('main')).not.toHaveAttribute('inert')
})

test('the Close button closes it and focus goes back to the button', async () => {
  const user = await openDialog()
  await user.click(within(dialog()!).getByRole('button', { name: 'Close' }))
  expect(dialog()).toBeNull()
  expect(openButton()).toHaveFocus()
})

test('a tap outside the panel closes it; a press inside that ends outside does not', async () => {
  await openDialog()
  const backdrop = document.querySelector('.rules-viewer')!
  fireEvent.pointerDown(dialog()!)
  fireEvent.click(backdrop)
  expect(dialog()).toBeInTheDocument()
  fireEvent.click(dialog()!)
  expect(dialog()).toBeInTheDocument()
  fireEvent.pointerDown(backdrop)
  fireEvent.click(backdrop)
  expect(dialog()).toBeNull()
  expect(openButton()).toHaveFocus()
})

describe('in the app', () => {
  test('the join screen has the button, and opening it makes the screen inert', async () => {
    const user = userEvent.setup()
    const { room, connect } = fakeDeps()
    render(<App connect={connect} />)
    act(() => room.push(fakeView()))
    await user.click(openButton())
    expect(rulesBox()).toHaveFocus()
    expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('inert')
    await user.keyboard('{Escape}')
    expect(openButton()).toHaveFocus()
    expect(screen.getByRole('textbox', { name: 'Your nickname' })).toBeInTheDocument()
  })

  test('the lobby has it too', async () => {
    const user = userEvent.setup()
    const { room, connect } = fakeDeps('tok')
    render(<App connect={connect} />)
    const fox = { id: 'fox', nickname: 'Fox', status: 'seated' as const }
    act(() =>
      room.push(
        fakeView({
          room: {
            ...fakeView().room,
            people: [{ ...fox, isHost: true, away: false }],
            hostId: 'fox',
          },
          you: fox,
        }),
      ),
    )
    expect(screen.getByRole('heading', { name: 'Lobby' })).toBeInTheDocument()
    await user.click(openButton())
    expect(dialog()).toBeInTheDocument()
    await user.click(within(dialog()!).getByRole('button', { name: 'Close' }))
    expect(openButton()).toHaveFocus()
  })
})
