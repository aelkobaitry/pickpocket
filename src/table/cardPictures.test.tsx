import { act, fireEvent, render, screen } from '@testing-library/react'
import { Card } from './Card'
import { ALL_ART, artFor } from './cardArt'
import { PICTURE_WAIT_MS, loadCardPictures } from './cardPictures'

const picture = (name: string) => screen.getByRole('img', { name }).querySelector('img')!

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete document.documentElement.dataset.backs
})

test('a card’s picture is marked once it loads, or fails', () => {
  render(
    <>
      <Card kind="burgle" label="loads" />
      <Card kind="purify" label="fails" />
    </>,
  )
  const [loads, fails] = [picture('loads'), picture('fails')]
  for (const img of [loads, fails]) {
    expect(img).not.toHaveAttribute('data-loaded')
    expect(img).not.toHaveAttribute('data-late')
  }
  fireEvent.load(loads)
  expect(loads).toHaveAttribute('data-loaded')
  fireEvent.error(fails)
  expect(fails).toHaveAttribute('data-failed')
  expect(fails).not.toHaveAttribute('data-loaded')
})

test('a picture already seen shows at once on the next card', () => {
  const { unmount } = render(<Card kind="scavenge" label="first" />)
  expect(picture('first')).not.toHaveAttribute('data-loaded')
  fireEvent.load(picture('first'))
  unmount()
  render(<Card kind="scavenge" label="next" size="large" />)
  expect(picture('next')).toHaveAttribute('data-loaded')
})

test('a card waits for a slow picture only so long, wherever else it shows meanwhile', () => {
  const { unmount } = render(<Card kind="wildfire" label="flying" />)
  act(() => vi.advanceTimersByTime(PICTURE_WAIT_MS - 100))
  expect(picture('flying')).not.toHaveAttribute('data-late')
  unmount()
  render(<Card kind="wildfire" label="landed" />)
  expect(picture('landed')).not.toHaveAttribute('data-late')
  act(() => vi.advanceTimersByTime(100))
  expect(picture('landed')).toHaveAttribute('data-late')
  render(<Card kind="wildfire" label="later" />)
  expect(picture('later')).toHaveAttribute('data-late')
})

test('every picture is fetched ahead, the back first and a few at a time, whatever fails', () => {
  const asked: { src: string; onload?: () => void; onerror?: () => void }[] = []
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      constructor() {
        asked.push(this)
      }
    },
  )
  loadCardPictures()
  expect(asked).toHaveLength(4)
  expect(asked[0].src).toContain('back')
  expect(document.documentElement).not.toHaveAttribute('data-backs')
  asked[0].onload!()
  expect(document.documentElement).toHaveAttribute('data-backs')
  for (let i = 1; i < asked.length; i++) {
    if (i === 2) asked[i].onerror!()
    else asked[i].onload!()
  }
  expect(asked.map(({ src }) => src).sort()).toEqual([...ALL_ART].sort())

  render(<Card kind="recycle" label="fetched" />)
  expect(ALL_ART).toContain(artFor('recycle')!.src)
  expect(picture('fetched')).toHaveAttribute('data-loaded')
})

test('card backs show without their picture when it is slow', () => {
  vi.stubGlobal('Image', class {})
  loadCardPictures()
  vi.advanceTimersByTime(PICTURE_WAIT_MS - 1)
  expect(document.documentElement).not.toHaveAttribute('data-backs')
  vi.advanceTimersByTime(1)
  expect(document.documentElement).toHaveAttribute('data-backs')
})
