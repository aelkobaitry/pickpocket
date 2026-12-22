import type { ReactNode } from 'react'
import type { Rarity } from '../game/index.js'
import { artFor } from '../table/cardArt.ts'
import { RARITY_NAMES, cardLook } from '../table/cardLook.ts'
import { DECK_BY_RARITY, STANDARD_DECK, copiesText } from './standardDeck.ts'
import type { DeckEntry } from './standardDeck.ts'
import { CARD_RULINGS, RULE_SECTIONS } from './rulesText.ts'

const DECK_SIZE = STANDARD_DECK.reduce((sum, entry) => sum + entry.copies, 0)
export const CARDS_TITLE = 'The cards'

// The book's text as a run of blocks; pagination never splits one.
export type Block =
  | { type: 'contents' }
  | { type: 'heading'; text: string }
  | { type: 'line'; text: string; drop: boolean }
  | { type: 'rarity'; rarity: Rarity }
  | { type: 'card'; entry: DeckEntry }

export interface BookBlock {
  block: Block
  breakBefore: boolean
  keepWithNext: boolean
}

const deckLine = `The standard deck holds ${DECK_SIZE} cards. A card’s border shows its rarity. The card pool can be changed between games, so a game may hold a different mix.`

export const BOOK_BLOCKS: readonly BookBlock[] = [
  { block: { type: 'contents' }, breakBefore: true, keepWithNext: false },
  ...[...RULE_SECTIONS, { title: CARDS_TITLE, lines: [deckLine] }].flatMap((section) => [
    {
      block: { type: 'heading', text: section.title } as const,
      breakBefore: true,
      keepWithNext: true,
    },
    ...section.lines.map((text, i) => ({
      block: { type: 'line', text, drop: i === 0 } as const,
      breakBefore: false,
      keepWithNext: false,
    })),
  ]),
  ...DECK_BY_RARITY.flatMap(({ rarity, cards }) => [
    { block: { type: 'rarity', rarity } as const, breakBefore: false, keepWithNext: true },
    ...cards.map((entry) => ({
      block: { type: 'card', entry } as const,
      breakBefore: false,
      keepWithNext: false,
    })),
  ]),
]

export const CONTENTS_TITLES = [...RULE_SECTIONS.map((s) => s.title), CARDS_TITLE]

// Where each contents line's heading landed, once paginated.
export function headingPages(pages: readonly number[][]): Map<string, number> {
  const found = new Map<string, number>()
  pages.forEach((run, page) => {
    for (const i of run) {
      const { block } = BOOK_BLOCKS[i]
      if (block.type === 'heading') found.set(block.text, page)
    }
  })
  return found
}

function cardEntry(entry: DeckEntry, measuring: boolean) {
  const { def, copies } = entry
  const look = cardLook(def.kind)
  const art = artFor(def.kind)
  const ruling = CARD_RULINGS[def.kind]
  return (
    <>
      <span className="book-art" aria-hidden="true">
        {art && !measuring ? (
          <img src={art.src} alt="" draggable={false} />
        ) : (
          !art && <span className="book-glyph">{look.glyph}</span>
        )}
      </span>
      <div className="book-card-words">
        <h5 className="book-card-name">{def.name}</h5>
        <p className="book-card-text">{def.text}</p>
        <p className="book-card-copies">{copiesText(copies)}</p>
        {ruling && <p className="book-card-ruling">{ruling}</p>}
      </div>
    </>
  )
}

interface RenderArgs {
  // Page number (from 0) of each heading, for the contents.
  headings: Map<string, number>
  // The hidden copy used to measure: marks each block and leaves the pictures out.
  measuring?: boolean
}

function blockView(index: number, { headings, measuring = false }: RenderArgs): ReactNode {
  const { block } = BOOK_BLOCKS[index]
  const mark = measuring ? { 'data-block': index } : {}
  switch (block.type) {
    case 'contents':
      return (
        <div key={index} className="book-contents" {...mark}>
          <h3>Contents</h3>
          <span className="book-ornament" aria-hidden="true">
            ❧
          </span>
          <ol>
            {CONTENTS_TITLES.map((title) => {
              const page = headings.get(title)
              return (
                <li key={title}>
                  <span>{title}</span>
                  <span className="book-leader" aria-hidden="true" />
                  {page !== undefined && (
                    <span className="book-contents-page">
                      <span className="visually-hidden">, page </span>
                      {page + 1}
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )
    case 'heading':
      return (
        <h3 key={index} {...mark}>
          {block.text}
        </h3>
      )
    case 'line':
      return (
        <p key={index} className={block.drop ? 'book-drop' : undefined} {...mark}>
          {block.text}
        </p>
      )
    case 'rarity':
      return (
        <h4 key={index} className="book-rarity" {...mark}>
          {RARITY_NAMES[block.rarity]} cards
        </h4>
      )
    case 'card':
      return (
        <li
          key={index}
          className="book-card"
          data-kind={block.entry.def.kind}
          data-rarity={block.entry.def.rarity}
          {...mark}
        >
          {cardEntry(block.entry, measuring)}
        </li>
      )
  }
}

// Card entries in a row on one page share a list named for their rarity.
export function blocksView(indexes: readonly number[], args: RenderArgs): ReactNode[] {
  const out: ReactNode[] = []
  for (let k = 0; k < indexes.length; k++) {
    const { block } = BOOK_BLOCKS[indexes[k]]
    if (block.type !== 'card') {
      out.push(blockView(indexes[k], args))
      continue
    }
    const rarity = block.entry.def.rarity
    const run: number[] = []
    while (k < indexes.length) {
      const next = BOOK_BLOCKS[indexes[k]].block
      if (next.type !== 'card' || next.entry.def.rarity !== rarity) break
      run.push(indexes[k])
      k++
    }
    k--
    out.push(
      <ul
        key={`cards-${run[0]}`}
        className="book-cards"
        aria-label={`${RARITY_NAMES[rarity]} cards`}
      >
        {run.map((i) => blockView(i, args))}
      </ul>,
    )
  }
  return out
}

// A card page's running head names the rarity it carries on with.
export function runningHead(indexes: readonly number[]): string | null {
  const first = indexes.length > 0 ? BOOK_BLOCKS[indexes[0]].block : null
  return first?.type === 'card' ? `${RARITY_NAMES[first.entry.def.rarity]} cards` : null
}
