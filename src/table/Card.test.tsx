import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import { Card } from './Card'
import { artFor } from './cardArt'
import { cardLabel } from './cardLook'

const burgle = CARD_DEFS.find((def) => def.kind === 'burgle')!

test('a face-up card shows its name, text and rarity from the card data', () => {
  render(<Card kind="burgle" size="large" />)
  const card = screen.getByRole('img', {
    name: 'Burgle, common: Steal 2 random cards from another player.',
  })
  expect(card).toHaveTextContent(burgle.name)
  expect(card).toHaveTextContent(burgle.text)
  expect(card).toHaveTextContent('Common')
  expect(card).toHaveAttribute('data-effect', burgle.effect.type)
  expect(card).toHaveAttribute('data-rarity', 'common')
})

test('rare and legendary cards say so', () => {
  render(
    <>
      <Card kind="purify" />
      <Card kind="raise-dead" />
    </>,
  )
  expect(screen.getByRole('img', { name: /^Purify, rare:/ })).toHaveTextContent('Rare')
  expect(screen.getByRole('img', { name: /^Raise Dead, legendary:/ })).toHaveAttribute(
    'data-rarity',
    'legendary',
  )
})

test('every card kind has a look of its own', () => {
  render(
    <>
      {CARD_DEFS.map((def) => (
        <Card key={def.kind} kind={def.kind} />
      ))}
    </>,
  )
  for (const def of CARD_DEFS) {
    expect(screen.getByRole('img', { name: cardLabel(def.kind) })).toBeInTheDocument()
  }
})

test('a card back hides the face', () => {
  render(<Card kind="burgle" faceDown />)
  const card = screen.getByRole('img', { name: 'Face-down card' })
  expect(card).toHaveAttribute('data-face', 'down')
  expect(card).not.toHaveAttribute('data-kind')
  expect(card).toBeEmptyDOMElement()
  expect(screen.queryByText(burgle.name)).not.toBeInTheDocument()
})

test('an interactive card is a labelled button', async () => {
  const onClick = vi.fn()
  render(<Card kind="burgle" onClick={onClick} selected={false} />)
  const button = screen.getByRole('button', { name: cardLabel('burgle') })
  expect(button).toHaveAttribute('type', 'button')
  expect(button).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(button)
  expect(onClick).toHaveBeenCalledOnce()
})

test('a disabled card cannot be pressed', async () => {
  const onClick = vi.fn()
  render(<Card kind="burgle" onClick={onClick} disabled />)
  const button = screen.getByRole('button')
  expect(button).toBeDisabled()
  await userEvent.click(button)
  expect(onClick).not.toHaveBeenCalled()
})

test('an unknown kind still renders with its kind as the name', () => {
  render(<Card kind="mystery" />)
  expect(screen.getByRole('img', { name: 'mystery' })).toHaveTextContent('mystery')
})

test('every card has its art, and a card with full-art copies has that picture too', () => {
  for (const def of CARD_DEFS) {
    expect(artFor(def.kind)).toMatchObject({ full: false })
    expect(artFor(def.kind)!.src).toContain(def.kind)
    if (def.fullArt) expect(artFor(def.kind, 'full')!.src).toContain(`${def.kind}-full`)
  }
  expect(artFor('burgle', 'full')).toEqual(artFor('burgle'))
})

test('a card with art shows its picture and keeps its name, rules and rarity', () => {
  render(<Card kind="burgle" size="large" />)
  const card = screen.getByRole('img', { name: cardLabel('burgle') })
  expect(card).toHaveAttribute('data-art', 'card')
  expect(card.querySelector('img')).toHaveAttribute('src', artFor('burgle')!.src)
  expect(card).toHaveTextContent(burgle.name)
  expect(card).toHaveTextContent(burgle.text)
  expect(card).toHaveTextContent('Common')
  expect(card.querySelector('.card-glyph')).toBeNull()
})

test('a full-art copy shows the full-art picture', () => {
  render(<Card kind="giant-shield" art="full" />)
  const card = screen.getByRole('img', { name: cardLabel('giant-shield') })
  expect(card).toHaveAttribute('data-art', 'full')
  expect(card.querySelector('img')).toHaveAttribute('src', artFor('giant-shield', 'full')!.src)
})

test('a card is named over its art only when asked', () => {
  render(
    <>
      <Card kind="burgle" label="plain" />
      <Card kind="burgle" label="named" named />
    </>,
  )
  expect(screen.getByRole('img', { name: 'plain' })).not.toHaveAttribute('data-named')
  expect(screen.getByRole('img', { name: 'named' })).toHaveAttribute('data-named')
})

test('a card with no picture keeps the glyph look', () => {
  render(<Card kind="mystery" />)
  const card = screen.getByRole('img', { name: 'mystery' })
  expect(card).not.toHaveAttribute('data-art')
  expect(card.querySelector('img')).toBeNull()
  expect(card.querySelector('.card-glyph')).not.toBeNull()
})
