import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import { Card } from './Card'

const snatch = CARD_DEFS.find((def) => def.kind === 'snatch')!

test('a face-up card shows its name and text from the card data', () => {
  render(<Card kind="snatch" size="large" />)
  const card = screen.getByRole('img', { name: `${snatch.name}: ${snatch.text}` })
  expect(card).toHaveTextContent(snatch.name)
  expect(card).toHaveTextContent(snatch.text)
  expect(card).toHaveAttribute('data-effect', snatch.effect.type)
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
    expect(screen.getByRole('img', { name: `${def.name}: ${def.text}` })).toBeInTheDocument()
  }
})

test('a card back hides the face', () => {
  render(<Card kind="snatch" faceDown />)
  const card = screen.getByRole('img', { name: 'Face-down card' })
  expect(card).toHaveAttribute('data-face', 'down')
  expect(card).not.toHaveAttribute('data-kind')
  expect(card).toBeEmptyDOMElement()
  expect(screen.queryByText(snatch.name)).not.toBeInTheDocument()
})

test('an interactive card is a labelled button', async () => {
  const onClick = vi.fn()
  render(<Card kind="snatch" onClick={onClick} selected={false} />)
  const button = screen.getByRole('button', { name: `${snatch.name}: ${snatch.text}` })
  expect(button).toHaveAttribute('type', 'button')
  expect(button).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(button)
  expect(onClick).toHaveBeenCalledOnce()
})

test('a disabled card cannot be pressed', async () => {
  const onClick = vi.fn()
  render(<Card kind="snatch" onClick={onClick} disabled />)
  const button = screen.getByRole('button')
  expect(button).toBeDisabled()
  await userEvent.click(button)
  expect(onClick).not.toHaveBeenCalled()
})

test('an unknown kind still renders with its kind as the name', () => {
  render(<Card kind="mystery" />)
  expect(screen.getByRole('img', { name: 'mystery' })).toHaveTextContent('mystery')
})
