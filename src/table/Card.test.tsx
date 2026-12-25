import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CARD_DEFS } from '../game/index.js'
import { Card } from './Card'
import { Pile } from './Pile'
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

test('a picture is marked once it loads, or fails, so it fades in over its placeholder', () => {
  render(
    <>
      <Card kind="burgle" label="loads" />
      <Card kind="purify" label="fails" />
    </>,
  )
  const loads = screen.getByRole('img', { name: 'loads' }).querySelector('img')!
  const fails = screen.getByRole('img', { name: 'fails' }).querySelector('img')!
  expect(loads).not.toHaveAttribute('data-loaded')
  Object.defineProperty(loads, 'naturalWidth', { value: 400 })
  fireEvent.load(loads)
  expect(loads).toHaveAttribute('data-loaded')
  fireEvent.error(fails)
  expect(fails).toHaveAttribute('data-failed')
  expect(fails).not.toHaveAttribute('data-loaded')
})

test('a picture already seen shows at once on the next card, without its placeholder', () => {
  const { unmount } = render(<Card kind="scavenge" label="first" />)
  const first = screen.getByRole('img', { name: 'first' }).querySelector('img')!
  expect(first).not.toHaveAttribute('data-loaded')
  fireEvent.load(first)
  unmount()
  render(<Card kind="scavenge" label="next" size="large" />)
  const next = screen.getByRole('img', { name: 'next' }).querySelector('img')!
  expect(next).toHaveAttribute('data-loaded')
})

test('a full-art copy shows the full-art picture', () => {
  render(<Card kind="giant-shield" art="full" />)
  const card = screen.getByRole('img', { name: cardLabel('giant-shield') })
  expect(card).toHaveAttribute('data-art', 'full')
  expect(card.querySelector('img')).toHaveAttribute('src', artFor('giant-shield', 'full')!.src)
})

test.each(['small', 'normal', 'large'] as const)(
  'a %s face shows its art, then its name, then its rules',
  (size) => {
    render(
      <>
        <Card kind="burgle" size={size} label="card" />
        <Card kind="giant-shield" art="full" size={size} label="full" />
      </>,
    )
    for (const [label, kind] of [
      ['card', 'burgle'],
      ['full', 'giant-shield'],
    ] as const) {
      const face = screen.getByRole('img', { name: label })
      const def = CARD_DEFS.find((d) => d.kind === kind)!
      const parts = [...face.children].map((child) => child.className)
      expect(parts.indexOf('card-art')).toBe(0)
      expect(parts.indexOf('card-name')).toBeLessThan(parts.indexOf('card-text'))
      expect(face.querySelector('.card-name')).toHaveTextContent(def.name)
      expect(face.querySelector('.card-text')).toHaveTextContent(def.text)
      expect(face).toHaveAttribute('data-size', size)
    }
  },
)

test('the face in your hand, on the discard pile and in front of a seat is the same', () => {
  render(
    <>
      <Card kind="burgle" label="hand" onClick={() => {}} />
      <Card kind="burgle" label="pile" />
      <Card kind="burgle" label="front" size="small" className="seat-front-card" />
    </>,
  )
  const faces = ['hand', 'pile', 'front'].map((name) =>
    screen.getByRole(name === 'hand' ? 'button' : 'img', { name }),
  )
  for (const face of faces) {
    expect(face).toHaveAttribute('data-art', 'card')
    expect(face).toHaveTextContent(burgle.text)
  }
})

test('a card with no picture keeps the glyph look', () => {
  render(<Card kind="mystery" />)
  const card = screen.getByRole('img', { name: 'mystery' })
  expect(card).not.toHaveAttribute('data-art')
  expect(card.querySelector('img')).toBeNull()
  expect(card.querySelector('.card-glyph')).not.toBeNull()
})

test('the discard pile shows its top card with its rules', () => {
  const { container } = render(<Pile kind="discard" count={3} top={{ kind: 'burgle' }} />)
  const face = container.querySelector('.card-face[data-kind="burgle"]')
  expect(face?.querySelector('.card-name')).toHaveTextContent(burgle.name)
  expect(face?.querySelector('.card-text')).toHaveTextContent(burgle.text)
})
