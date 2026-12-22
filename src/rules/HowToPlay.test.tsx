import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import deckFile from '../../config/deck.json'
import App from '../App'
import { CARD_DEFS, DEFAULT_GAME_CONFIG } from '../game/index.js'
import { RARITY_NAMES } from '../table/cardLook'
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
const book = () => within(dialog()!).getByRole('group', { name: 'Rule book' })
const next = () => within(dialog()!).getByRole('button', { name: 'Next' })
const back = () => within(dialog()!).getByRole('button', { name: 'Back' })
const count = () => dialog()!.querySelector('.book-count')!.textContent
const shownPages = () => [...dialog()!.querySelectorAll<HTMLElement>('.book-slot[data-page]')]

async function openDialog() {
  const user = userEvent.setup()
  render(<Screen />)
  await user.click(openButton())
  return user
}

// Pages not showing aren't rendered, so reading the book means turning to its end.
async function readEveryPage(user: ReturnType<typeof userEvent.setup>) {
  const pages: HTMLElement[] = []
  for (;;) {
    pages.push(...shownPages().map((page) => page.cloneNode(true) as HTMLElement))
    if (next().getAttribute('aria-disabled') === 'true') return pages
    await user.click(next())
  }
}

test('the button opens the rule book in a dialog, focus in the book and the screen behind inert', async () => {
  render(<Screen />)
  expect(openButton()).toHaveAttribute('aria-haspopup', 'dialog')
  expect(dialog()).toBeNull()
  await userEvent.setup().click(openButton())
  expect(dialog()).toBeInTheDocument()
  expect(dialog()).toHaveAttribute('aria-modal', 'true')
  expect(book()).toHaveFocus()
  expect(document.querySelector('main')).toHaveAttribute('inert')
  expect(within(dialog()!).getByRole('heading', { name: 'Contents' })).toBeInTheDocument()
  expect(count()).toMatch(/^Page 1 of \d+$/)
})

test('the contents list every section and the cards, each with its page', async () => {
  await openDialog()
  const items = within(dialog()!).getAllByRole('listitem')
  expect(items.map((li) => li.querySelector('span')!.textContent)).toEqual([
    ...RULE_SECTIONS.map((section) => section.title),
    'The cards',
  ])
  for (const item of items) expect(item).toHaveTextContent(/, page \d+$/)
})

test('each rule section starts its own page, and every card shows on some page', async () => {
  const user = await openDialog()
  const pages = await readEveryPage(user)
  for (const section of RULE_SECTIONS) {
    const page = pages.find((p) => p.querySelector('h3')?.textContent === section.title)
    expect(page, section.title).toBeDefined()
    expect(page!.querySelector('.book-text')!.firstElementChild!.tagName).toBe('H3')
    for (const line of section.lines) expect(page).toHaveTextContent(line)
  }
  const shown = pages.flatMap((p) => [...p.querySelectorAll<HTMLElement>('li[data-kind]')])
  expect(shown.map((li) => li.dataset.kind).sort()).toEqual(IN_DECK.map((d) => d.kind).sort())
  for (const def of IN_DECK) {
    const item = shown.find((li) => li.dataset.kind === def.kind)!
    expect(item.closest('ul')).toHaveAttribute('aria-label', `${RARITY_NAMES[def.rarity]} cards`)
    expect(item).toHaveAttribute('data-rarity', def.rarity)
    expect(item.querySelector('h5')).toHaveTextContent(def.name)
    expect(item).toHaveTextContent(def.text)
    const copies = COPIES[def.kind]
    expect(item).toHaveTextContent(
      `${copies} ${copies === 1 ? 'copy' : 'copies'} in the standard deck`,
    )
    expect(item).toHaveTextContent(CARD_RULINGS[def.kind])
    expect(item.querySelector('.book-art img')).toHaveAttribute('src')
  }
  const total = IN_DECK.reduce((sum, def) => sum + COPIES[def.kind], 0)
  const deckLine = `The standard deck holds ${total} cards.`
  expect(pages.some((p) => p.textContent!.includes(deckLine))).toBe(true)
  for (const def of SWITCHED_OFF) {
    expect(pages.some((p) => p.querySelector(`[data-kind="${def.kind}"]`))).toBe(false)
  }
})

test('a spread shows two pages and counts them; Back returns; the ends stay put', async () => {
  const user = await openDialog()
  expect(back()).toHaveAttribute('aria-disabled', 'true')
  expect(shownPages()).toHaveLength(1)
  await user.click(next())
  expect(count()).toMatch(/^Page 2–3 of \d+$/)
  expect(shownPages()).toHaveLength(2)
  await user.click(back())
  expect(count()).toMatch(/^Page 1 of /)
  await user.click(back())
  expect(count()).toMatch(/^Page 1 of /)
  expect(back()).toHaveAttribute('aria-disabled', 'true')
})

test('the arrow keys turn the pages', async () => {
  const user = await openDialog()
  await user.keyboard('{ArrowRight}')
  expect(count()).toMatch(/^Page 2–3 of /)
  await user.keyboard('{ArrowLeft}')
  expect(count()).toMatch(/^Page 1 of /)
})

test('a phone held upright reads one page at a time', async () => {
  const width = window.innerWidth
  window.innerWidth = 390
  try {
    const user = await openDialog()
    expect(document.querySelector('.book-viewer')).toHaveAttribute('data-shape', 'single')
    expect(count()).toMatch(/^Page 1 of \d+$/)
    await user.click(next())
    expect(count()).toMatch(/^Page 2 of \d+$/)
    expect(dialog()!.querySelectorAll('.book-slot')).toHaveLength(1)
  } finally {
    window.innerWidth = width
  }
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

test('a tap outside the book closes it; a press on the book that ends outside does not', async () => {
  await openDialog()
  const backdrop = document.querySelector('.book-viewer')!
  fireEvent.pointerDown(book())
  fireEvent.click(backdrop)
  expect(dialog()).toBeInTheDocument()
  fireEvent.click(book())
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
    expect(book()).toHaveFocus()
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
