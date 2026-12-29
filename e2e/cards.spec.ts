import { expect } from '@playwright/test'
import type { Page, Route } from '@playwright/test'
import { test } from './support.ts'

const PICTURES = /\/assets\/[^/]*\.webp$/

async function showCards(page: Page): Promise<void> {
  await page.goto('/previews/cards')
  await page.waitForFunction(() => {
    const pictures = [...document.querySelectorAll<HTMLElement>('.card-art img')]
    return pictures.length > 0 && pictures.every((img) => 'loaded' in img.dataset)
  })
  await page.evaluate(async () => {
    await document.fonts.ready
    // Everything on the page that ends by itself, such as a picture fading in.
    const ends = document
      .getAnimations()
      .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
    await Promise.allSettled(ends.map((a) => a.finished))
  })
}

async function pixels(page: Page, shot: Buffer) {
  const { width, height, data } = await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const context = canvas.getContext('2d')!
      context.drawImage(img, 0, 0)
      const { data } = context.getImageData(0, 0, img.width, img.height)
      let text = ''
      for (let i = 0; i < data.length; i += 0x8000) {
        text += String.fromCharCode(...data.subarray(i, i + 0x8000))
      }
      return { width: img.width, height: img.height, data: btoa(text) }
    },
    `data:image/png;base64,${shot.toString('base64')}`,
  )
  const bytes = Buffer.from(data, 'base64')
  return Array.from({ length: width * height }, (_, i) => ({
    x: i % width,
    y: Math.floor(i / width),
    width,
    height,
    rgb: [bytes[i * 4], bytes[i * 4 + 1], bytes[i * 4 + 2]] as const,
  }))
}

// Every picture plain green, so anything else on a card is the card's own.
const plainPictures = (page: Page) =>
  page.route(PICTURES, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#0c0"/></svg>',
    }),
  )

test('a card’s picture fills its place, with no placeholder showing past it', async ({ page }) => {
  await plainPictures(page)
  await showCards(page)

  const loose = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.card[data-art]')].flatMap((card) => {
      const place = card.querySelector('.card-art')!.getBoundingClientRect()
      const picture = card.querySelector('.card-art img')!.getBoundingClientRect()
      const gaps = (['left', 'top', 'right', 'bottom'] as const).map((side) =>
        Math.abs(place[side] - picture[side]),
      )
      return Math.max(...gaps) > 0.1
        ? [`${card.dataset.kind} at ${place.width}px: ${gaps.join(', ')}`]
        : []
    }),
  )
  expect(loose).toEqual([])

  // Turned a little, as in a fan, where smoothing blends the edges. Without words, since the browser
  // may smooth letters with a red fringe.
  await page.addStyleTag({
    content: '.card { rotate: 5deg } .card-name, .card-text, .card-rarity { visibility: hidden }',
  })
  const large = page.getByRole('region', { name: 'Large cards' })
  const hand = page.getByRole('region', { name: 'Cards in your hand' })
  for (const card of [large.locator('.card').first(), hand.locator('.card').first()]) {
    const art = card.locator('.card-art')
    await art.scrollIntoViewIfNeeded()
    const red = (await pixels(page, await art.screenshot())).filter(
      ({ rgb: [r, g, b] }) => r > g + 12 && r > b + 6,
    )
    expect(red).toHaveLength(0)
  }
})

test('nothing darkens or covers a full-art picture behind its words', async ({ page }) => {
  await plainPictures(page)
  await showCards(page)
  const inks = await page
    .locator('.card[data-art="full"] :is(.card-name, .card-text)')
    .evaluateAll((words) => [...new Set(words.map((word) => getComputedStyle(word).color))])
  expect(inks).toEqual(['rgb(20, 16, 32)'])
  await page.addStyleTag({
    content:
      '.card-name, .card-text { color: transparent !important; text-shadow: none !important } .card-rarity { visibility: hidden }',
  })
  for (const region of ['Large cards', 'Cards in your hand']) {
    const cards = page.getByRole('region', { name: region }).locator('.card[data-art="full"]')
    await expect(cards).not.toHaveCount(0)
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded()
      const other = (await pixels(page, await card.locator('.card-art').screenshot())).filter(
        ({ x, y, width, height, rgb: [r, g, b] }) => {
          // Clear of the card's rounded corners and the thin line round its art.
          const rim = width * 0.08
          const inside = x > rim && x < width - rim && y > rim && y < height - rim
          return inside && (r > 6 || Math.abs(g - 204) > 6 || b > 6)
        },
      )
      expect(other).toHaveLength(0)
    }
  }
})

test('a card says the same in the same places at every size, with its rules whole', async ({
  page,
}) => {
  await showCards(page)
  const { read, problems } = await page.evaluate(() => {
    const problems: string[] = []
    // Where each line of words sits and how tall it is, as shares of the card's own sheet.
    const words = new Map<string, { at: string; lines: number[][] }>()
    const cards = [...document.querySelectorAll<HTMLElement>('.card[data-art]')]
    for (const card of cards) {
      const at = `${card.dataset.kind} (${card.dataset.art}) at ${card.offsetWidth}px`
      const sheet = card.querySelector('.card-sheet')!.getBoundingClientRect()
      const inside = card.clientWidth
      if (Math.abs(sheet.width - inside) > 1 || sheet.height < card.clientHeight - 1) {
        problems.push(`${at}: its sheet is ${sheet.width} by ${sheet.height}px`)
      }
      const text = card.querySelector('.card-text')!
      if (text.scrollHeight > text.clientHeight) {
        problems.push(`${at}: rules cut off, ${text.scrollHeight}px in ${text.clientHeight}px`)
      }
      const lines = ['.card-name', '.card-rarity', '.card-text'].flatMap((selector) => {
        const range = document.createRange()
        range.selectNodeContents(card.querySelector(selector)!)
        return [...range.getClientRects()].map((box) =>
          [box.left - sheet.left, box.top - sheet.top, box.width, box.height].map(
            (n) => n / sheet.width,
          ),
        )
      })
      const face = `${card.dataset.kind} (${card.dataset.art})`
      const first = words.get(face)
      if (!first) words.set(face, { at, lines })
      else if (
        first.lines.length !== lines.length ||
        lines.some((line, i) => line.some((n, k) => Math.abs(n - first.lines[i][k]) > 0.002))
      ) {
        problems.push(`${at} isn't laid out as ${first.at}`)
      }
    }
    return { read: cards.length / words.size, problems }
  })
  expect(read).toBe(5)
  expect(problems).toEqual([])
})

// How the cards that show their face stand on the table: out of sight, or without their picture.
const faces = (page: Page) =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll<HTMLElement>('.hand > .card[data-art]')]
    const unseen = (el: Element) => getComputedStyle(el).opacity === '0'
    return {
      cards: cards.length,
      hidden: cards.filter(unseen).length,
      bare: cards.filter((card) => unseen(card.querySelector('.card-art img')!)).length,
      backs: [...document.querySelectorAll('.card-back')].filter(unseen).length > 0,
    }
  })

test('a card shows only with its picture, unless that is slow', async ({ page }) => {
  const held: Route[] = []
  let holding = true
  await page.route(PICTURES, (route) => (holding ? void held.push(route) : route.continue()))
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(3_600_000)
  // The page counts as loaded only once its pictures are, and these don't come.
  await page.goto('/previews/3', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.hand > .card')).not.toHaveCount(0)
  const waiting = await faces(page)
  expect(waiting).toEqual({
    cards: waiting.cards,
    hidden: waiting.cards,
    bare: waiting.cards,
    backs: true,
  })

  await page.clock.runFor(2_000)
  const late = await faces(page)
  expect(late).toEqual({ cards: waiting.cards, hidden: 0, bare: late.cards, backs: false })
  const first = page.locator('.hand > .card').first()
  await expect(first.locator('.card-name')).toBeVisible()

  holding = false
  await Promise.all(held.map((route) => route.continue()))
  await expect.poll(() => faces(page)).toMatchObject({ hidden: 0, bare: 0 })
})

test('the cards on screen don’t wait for the pictures fetched ahead', async ({ page }) => {
  await page.goto('/previews/3')
  await expect(page.locator('.hand .card-art img')).not.toHaveCount(0)
  const seen = await page
    .locator('.hand .card-art img')
    .evaluateAll((all) => all.map((img) => new URL((img as HTMLImageElement).src).pathname))
  expect(seen.length).toBeGreaterThan(0)

  // Reloaded in the middle of a game with nothing kept, every other picture never comes.
  await page.route(PICTURES, (route) =>
    seen.includes(new URL(route.request().url()).pathname) ? route.continue() : undefined,
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect.poll(() => faces(page)).toMatchObject({ cards: seen.length, hidden: 0, bare: 0 })
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('every picture is fetched while people are still joining', async ({ page }) => {
  await page.goto('/previews/cards')
  await expect(page.locator('.card-art img')).not.toHaveCount(0)
  const all = await page
    .locator('.card-art img')
    .evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).src.split('/').pop()!))
  const fetched = new Set<string>()
  page.on('requestfinished', (request) => {
    if (PICTURES.test(request.url())) fetched.add(request.url().split('/').pop()!)
  })
  await page.goto('/')
  await expect.poll(() => [...new Set(all)].filter((name) => !fetched.has(name))).toEqual([])
})
