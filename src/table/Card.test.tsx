import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import { Card } from './Card'
import { cardLabel } from './cardLook'

const snatch = CARD_DEFS.find((def) => def.kind === 'burgle')!

test('a face-up card shows its name, text and rarity from the card data', () => {
  render(<Card kind="burgle" size="large" />)
  const card = screen.getByRole('img', {
    name: 'Burgle, common: Steal 2 random cards from another player.',
  })
  expect(card).toHaveTextContent(snatch.name)
  expect(card).toHaveTextContent(snatch.text)
  expect(card).toHaveTextContent('Common')
  expect(card).toHaveAttribute('data-effect', snatch.effect.type)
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
  expect(screen.queryByText(snatch.name)).not.toBeInTheDocument()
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
