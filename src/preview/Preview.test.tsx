import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import { cardLook } from '../table/cardLook'
import Preview from './Preview'

test.each([
  ['3', 2],
  ['6', 5],
])('the %s-player table shows every opponent and a full hand', (mode, opponents) => {
  render(<Preview mode={mode} />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(hand.querySelectorAll('button.card')).toHaveLength(7)
  const rarities = [...hand.querySelectorAll('button.card')].map((c) =>
    c.getAttribute('data-rarity'),
  )
  expect(new Set(rarities)).toEqual(new Set(['common', 'rare', 'legendary']))
  expect(document.querySelectorAll('.seat-slot')).toHaveLength(opponents)
})

test('the 6-player table shows every seat mark', () => {
  render(<Preview mode="6" />)
  expect(screen.getByRole('group', { name: 'Magpie, 7 cards, Their turn' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Fox, 5 cards' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Raven, 8 cards, Giant Shield' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Otter, 3 cards, Away' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Badger, 0 cards, Out' })).toBeInTheDocument()
})

test('a bigger player count shows the biggest real game', () => {
  render(<Preview mode="8" />)
  expect(document.querySelectorAll('.seat-slot')).toHaveLength(5)
})

test('two players sit across from each other, and fewer shows the smallest real game', () => {
  for (const mode of ['2', '1']) {
    const { unmount } = render(<Preview mode={mode} />)
    expect(document.querySelectorAll('.seat-slot')).toHaveLength(1)
    unmount()
  }
})

test('the big-hand table deals twenty cards', () => {
  render(<Preview mode="hand" />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(hand.querySelectorAll('button.card')).toHaveLength(20)
})

test('the huge-hand table deals forty-five cards', () => {
  render(<Preview mode="huge" />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  expect(hand.querySelectorAll('button.card')).toHaveLength(45)
})

test('the watching table has every seat and no hand', () => {
  render(<Preview mode="watch" />)
  expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  expect(document.querySelectorAll('.seat')).toHaveLength(6)
})

test('the discard pile previews open the pile, fifteen cards or empty', () => {
  const { unmount } = render(<Preview mode="discard-pile" />)
  const dialog = screen.getByRole('dialog', { name: /^Discard pile/ })
  const cards = within(dialog).getAllByRole('button', { pressed: false })
  expect(cards).toHaveLength(15)
  expect(cards[0]).toHaveAttribute('data-card-id', 'c91')
  expect(dialog.querySelector('[data-art="full"]')).not.toBeNull()
  expect(screen.getByRole('button', { name: /^Discard pile, 15 cards, / })).toBeInTheDocument()
  unmount()
  render(<Preview mode="discard-pile-empty" />)
  expect(screen.getByRole('dialog', { name: /^Discard pile/ })).toHaveTextContent(
    'The discard pile is empty.',
  )
  expect(screen.getByRole('button', { name: 'Discard pile, 0 cards' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
})

test('the cards page shows each card, and each full-art copy, in every look', () => {
  render(<Preview mode="cards" />)
  const fullArt = CARD_DEFS.filter((def) => def.fullArt).length
  expect(fullArt).toBeGreaterThan(0)
  expect(document.querySelectorAll('.card-face')).toHaveLength((CARD_DEFS.length + fullArt) * 5)
  expect(document.querySelectorAll('.card-face[data-art="full"]')).toHaveLength(fullArt * 5)
  // A back in each row, then the stacks of one card and of twelve (drawn as three).
  expect(document.querySelectorAll('.preview-cards .card-back')).toHaveLength(5 + 1 + 3)
  for (const face of document.querySelectorAll('.card-face')) {
    const kind = face.getAttribute('data-kind')!
    expect(face).toHaveTextContent(cardLook(kind).name)
    expect(face).toHaveTextContent(cardLook(kind).text)
  }
})

test('the cancel window preview shows the panel, cancelled once, with a button for your card', () => {
  render(<Preview mode="window" />)
  const panel = screen.getByRole('region', { name: /^Magpie played / })
  expect(panel).toHaveAttribute('data-state', 'cancelled')
  expect(screen.getByRole('timer')).toHaveTextContent('0:04')
  expect(panel.querySelector('.window-alibi')).not.toBeNull()
})

test('the Counterattack preview offers both answers to the seat the card hits', () => {
  render(<Preview mode="counter" />)
  const panel = screen.getByRole('region', { name: /^Fox played Burgle at you/ })
  expect(panel.querySelector('.window-counter')).not.toBeNull()
  expect(panel.querySelector('.window-alibi')).not.toBeNull()
})

test.each([
  ['window', ['decoy-trap']],
  ['counter', ['counterattack', 'decoy-trap']],
  ['6', []],
])('the %s preview lifts and lights the cards that can answer', (mode, kinds) => {
  render(<Preview mode={mode} />)
  const ready = document.querySelectorAll('.hand > [data-ready]')
  expect([...ready].map((card) => card.getAttribute('data-kind'))).toEqual(kinds)
})

test.each([
  ['shield', 6, 7],
  ['shield-2', 2, 4],
  ['shield-3', 3, 5],
  ['shield-4', 4, 6],
  ['shield-5', 5, 7],
])('the %s preview lays a Giant Shield in front of every seat still in', (mode, seats, shields) => {
  render(<Preview mode={mode} />)
  expect(document.querySelectorAll('.seat-slot')).toHaveLength(seats - 1)
  expect(document.querySelectorAll('.seat-front-card[data-effect="shield"]')).toHaveLength(shields)
  expect(screen.getByRole('group', { name: /^Wren, 7 cards, .*Giant Shield/ })).toBeInTheDocument()
  // You and Magpie lay two, and the room around them counts both.
  const place = document.querySelector<HTMLElement>('.your-place')!
  expect(place.querySelectorAll('.seat-front-card')).toHaveLength(2)
  expect(place.style.getPropertyValue('--front-n')).toBe('2')
  const magpie = screen.getByRole('group', { name: /^Magpie, / })
  expect(magpie.querySelectorAll('.seat-front-card')).toHaveLength(2)
  expect(magpie.style.getPropertyValue('--front-n')).toBe('2')
})

test('the Dual Wield preview asks for the card to play with it', () => {
  render(<Preview mode="pair" />)
  const prompt = screen.getByRole('group', {
    name: /pick a card from your hand to play with it\.$/,
  })
  expect(prompt).toHaveTextContent('Cancel')
})

test('the two-player preview asks for Full Combo’s second player', () => {
  render(<Preview mode="combo" />)
  const prompt = screen.getByRole('group', {
    name: /^Full Combo at Fox: pick a player to discard a card from/,
  })
  expect(within(prompt).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  const targets = [...document.querySelectorAll('.seat-target')]
  expect(targets.map((b) => b.getAttribute('aria-label')).sort()).toEqual([
    'Fox, 5 cards',
    'Magpie, 7 cards',
  ])
})

test('the discard preview asks for a card of your own to discard', () => {
  render(<Preview mode="discard" />)
  const panel = screen.getByRole('region', { name: 'Pick 1 card to discard.' })
  expect(panel).toHaveTextContent('Magpie played Recycle.')
  expect(panel).toHaveTextContent('Fox has picked.')
  expect(panel.querySelectorAll('.choice-cards button.card')).toHaveLength(7)
})

test('the table previews deal only cards the starting pool holds', () => {
  render(<Preview mode="huge" />)
  const hand = screen.getByRole('group', { name: 'Your hand' })
  const kinds = new Set(
    [...hand.querySelectorAll<HTMLElement>('[data-kind]')].map((c) => c.dataset.kind),
  )
  expect(kinds.size).toBe(18)
  expect(kinds).not.toContain('recycle')
  expect(kinds).not.toContain('switcheroo')
})

test('the seat marks preview shows each mark and its log line', () => {
  render(<Preview mode="marks" />)
  expect(screen.getByRole('group', { name: /^Magpie, .*No Retreat/ })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: /^Fox, .*Skips turn/ })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: /^Raven, .*Extra turn/ })).toBeInTheDocument()
  expect(screen.getByRole('log')).toHaveTextContent(
    'Raven will take an extra turn next time round.',
  )
})

test('the choice previews ask the picker, with cards to pick that can be tried', () => {
  render(<Preview mode="choice" />)
  const panel = screen.getByRole('region', { name: 'Pick 1 card to take from Fox’s hand.' })
  const cards = panel.querySelectorAll<HTMLButtonElement>('.choice-cards button.card')
  expect(cards).toHaveLength(5)
  act(() => cards[1].click())
  expect(cards[1]).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
})

test('the rarity preview offers the three rarities', () => {
  render(<Preview mode="rarity" />)
  const panel = screen.getByRole('region', { name: 'Pick a rarity to loot from Fox’s hand.' })
  const group = screen.getByRole('group', { name: 'Rarities' })
  expect(panel).toContainElement(group)
  expect([...group.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
    'Common',
    'Rare',
    'Legendary',
  ])
})

test('the more preview offers another play or End turn', () => {
  render(<Preview mode="more" />)
  expect(screen.getByText(/You may play another card, or end your turn\./)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'End turn' })).toBeInTheDocument()
  expect(screen.getByRole('log')).toHaveTextContent('You took a card from Fox: Pickpocket.')
})

test.each([
  ['give', 'Pick 1 card to give to Magpie.', 'Fox has picked.'],
  [
    'pick-wait',
    'Magpie played Pickpocket at Fox.',
    'Waiting for Fox to pick 1 card to take from Fox’s hand…',
  ],
])('the %s preview shows its panel', (mode, heading, text) => {
  render(<Preview mode={mode} />)
  expect(screen.getByRole('region', { name: heading })).toHaveTextContent(text)
})

test('the face-down previews let you pick places and show the waiting side', () => {
  const { unmount } = render(<Preview mode="blind" />)
  const panel = screen.getByRole('region', { name: 'Pick 2 cards from Fox’s hand.' })
  const backs = within(panel).getAllByRole('button', { name: /^Fox’s card / })
  expect(backs).toHaveLength(5)
  act(() => backs[0].click())
  act(() => backs[4].click())
  expect(backs[4]).toHaveAttribute('aria-pressed', 'true')
  expect(within(panel).getByRole('button', { name: 'Confirm' })).toBeEnabled()
  unmount()

  render(<Preview mode="blind-wait" />)
  expect(screen.getByRole('region', { name: 'Magpie played Burgle at you.' })).toHaveTextContent(
    'Magpie is picking from your hand…',
  )
})

test('the explosion preview picks from each hand in its second round', () => {
  render(<Preview mode="blind-explosion" />)
  const panel = screen.getByRole('region', {
    name: 'Explosion 2: pick 1 card from each player to discard.',
  })
  expect(within(panel).getAllByRole('button', { name: /^Magpie’s card / })).toHaveLength(7)
  expect(within(panel).getAllByRole('button', { name: /^Fox’s card / })).toHaveLength(5)
  expect(screen.getByRole('log')).toHaveTextContent(
    'Explosion 2: Your Corpse Explosion goes off again.',
  )
})

test('the loot-again preview asks for a rarity after a match', () => {
  render(<Preview mode="loot-again" />)
  expect(
    screen.getByRole('region', {
      name: 'It matched. Pick a rarity again to loot from Fox’s hand.',
    }),
  ).toBeInTheDocument()
})

test('the game-over previews show the result and the next game', () => {
  const { unmount } = render(<Preview mode="over" />)
  expect(screen.getByRole('heading', { name: 'Fox won the game.' })).toBeInTheDocument()
  expect(screen.getByText('You finished 2nd.')).toBeInTheDocument()
  expect(screen.getByText('Waiting for Fox to go back to the lobby.')).toBeInTheDocument()
  unmount()

  render(<Preview mode="over-tie" />)
  expect(screen.getByRole('heading', { name: 'You and Fox tied for the win.' })).toBeInTheDocument()
})

test('the host’s game-over preview offers the lobby to a table with a newcomer', () => {
  render(<Preview mode="over-host" />)
  expect(screen.getByRole('heading', { name: 'You won the game.' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Back to lobby' })).toBeEnabled()
  expect(screen.getByText('5 seated for the next game, including you.')).toBeInTheDocument()
})

test('the watching game-over preview has no hand and says you’re watching', () => {
  render(<Preview mode="over-watch" />)
  expect(screen.queryByRole('group', { name: 'Your hand' })).not.toBeInTheDocument()
  expect(
    screen.getByText('You’re watching. You’ll get a seat if one frees up.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('list', { name: 'Finishing order' }).children).toHaveLength(6)
  expect(screen.getByText('6 seated for the next game.')).toBeInTheDocument()
})

test('the how-to-play preview opens the rules over the room list, sending nothing', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  render(<Preview mode="how-to-play" />)
  const dialog = screen.getByRole('dialog', { name: 'How to play' })
  expect(within(dialog).getByRole('group', { name: 'Rule book' })).toHaveFocus()
  expect(document.querySelector('main')).toHaveAttribute('inert')
  expect(await screen.findByText('Heron’s room')).toBeInTheDocument()
  expect(within(dialog).getByRole('heading', { name: 'Contents' })).toBeInTheDocument()
  expect(fetchSpy).not.toHaveBeenCalled()
  fetchSpy.mockRestore()
})

test.each([
  ['rooms', 'Playing or full', 7],
  ['rooms-empty', 'No public rooms yet', 0],
  ['rooms-20', 'Playing or full', 20],
])('the %s preview shows its list', async (mode, heading, count) => {
  render(<Preview mode={mode} />)
  expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument()
  expect(document.querySelectorAll('.room-row')).toHaveLength(count)
})

test('the rooms-down preview can’t reach the server', async () => {
  render(<Preview mode="rooms-down" />)
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument()
})

test('the chat preview mixes what people say with the game, and takes more', async () => {
  render(<Preview mode="chat" />)
  const log = screen.getByRole('log', { name: 'Chat' })
  const texts = () => [...log.children].map((li) => li.textContent)
  expect(texts().slice(-4)).toEqual([
    'Fox: sorry, had to be you',
    'You played Decoy Trap to cancel Fox’s Burgle.',
    'You: nice try',
    'Heron (watching): saw that coming',
  ])
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Chat' }))
  await user.type(screen.getByRole('textbox', { name: 'Message the table' }), 'ha{Enter}')
  expect(texts().at(-1)).toBe('You: ha')
})
