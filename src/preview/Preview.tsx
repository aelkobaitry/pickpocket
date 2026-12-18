import { CARD_DEFS } from '../game/index.js'
import './preview.css'
import { Card, CardStack, Hand, Pile, Seat, TableFrame } from '../table/index.ts'

const NICKNAMES = ['Magpie', 'Fox', 'Raven', 'Otter', 'Badger', 'Heron', 'Lynx']
const COUNTS = [7, 5, 8, 3, 6, 7, 2]
const KINDS = CARD_DEFS.map((def) => def.kind)

function TablePreview({ players }: { players: number }) {
  const opponents = NICKNAMES.slice(0, players - 1).map((name, i) => (
    <Seat
      key={name}
      name={name}
      count={COUNTS[i]}
      turn={i === 0}
      host={i === 1}
      shielded={i === 2}
      away={i === 4}
      out={i === 6}
    />
  ))
  const hand = KINDS.map((kind, i) => (
    <Card key={kind} kind={kind} onClick={() => {}} selected={i === 2} disabled={i === 6} />
  ))
  return (
    <TableFrame
      header={<PreviewHeader />}
      opponents={opponents}
      center={
        <>
          <Pile kind="draw" count={23} />
          <Pile kind="discard" count={9} top="snatch" />
        </>
      }
      hand={<Hand>{hand}</Hand>}
    />
  )
}

function CardsPreview() {
  return (
    <main className="preview-cards felt">
      <PreviewHeader />
      {(['large', 'normal', 'small'] as const).map((size) => (
        <section key={size} aria-label={`${size} cards`}>
          {KINDS.map((kind) => (
            <Card key={kind} kind={kind} size={size} />
          ))}
          <Card size={size} />
        </section>
      ))}
      <section aria-label="Stacks and piles">
        <CardStack count={0} />
        <CardStack count={1} />
        <CardStack count={12} />
        <Pile kind="draw" count={0} />
        <Pile kind="discard" count={0} />
      </section>
    </main>
  )
}

function PreviewHeader() {
  return (
    <nav className="preview-nav" aria-label="Previews">
      <strong>Pickpocket preview</strong>
      <a href="?preview=3">3 players</a>
      <a href="?preview=8">8 players</a>
      <a href="?preview=cards">Cards</a>
    </nav>
  )
}

export default function Preview({ mode }: { mode: string }) {
  if (mode === 'cards') return <CardsPreview />
  const players = Math.min(8, Math.max(2, Number.parseInt(mode, 10) || 8))
  return <TablePreview players={players} />
}
