import { useEffect, useRef, useState } from 'react'
import type { Card as CardData, PlayerView, Rarity } from '../game/index.js'
import { Card, RARITY_NAMES } from '../table/index.ts'
import { CountdownBar } from './CountdownBar.tsx'
import { choiceClock, choiceSummary, clockText } from './playText.ts'
import { keyOf } from './useChoice.ts'
import type { ChoiceControls } from './useChoice.ts'

interface ChoicePanelProps {
  game: PlayerView
  names: Readonly<Record<string, string>>
  now: () => number
  // Left out for a watcher; only a view with cards to pick from shows them.
  choice?: ChoiceControls
}

const SMALL_FROM = 9

export function ChoicePanel({ game, names, now, choice }: ChoicePanelProps) {
  const phase = game.phase.kind === 'choice' ? game.phase : null
  const running = phase !== null
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setTick((tick) => tick + 1), 250)
    return () => clearInterval(id)
  }, [running])

  const mine = choice ? phase?.mine : undefined
  const asking = mine && phase ? keyOf(game) : null
  const panel = useRef<HTMLElement>(null)
  const inside = useRef(false)
  useEffect(() => {
    if (asking !== null) {
      panel.current?.focus()
      return
    }
    if (!inside.current) return
    // The picked cards and the button are gone, so focus would fall to the page.
    const active = document.activeElement
    if (active === null || active === document.body) panel.current?.focus()
  }, [asking])

  const summary = choiceSummary(game, names)
  const clock = phase && choiceClock(phase, now(), game.config.choiceMs)
  if (!summary || !clock) return null
  const over = clock.seconds === 0
  const s = clock.seconds === 1 ? '' : 's'
  const timer = (
    <span className="window-timer" data-over={over || undefined}>
      <span role="timer" aria-label={`Pick countdown, ${clock.seconds} second${s} left`}>
        {clockText({ state: 'running', seconds: clock.seconds, urgent: false })}
      </span>
    </span>
  )
  const bar = phase && (
    <CountdownBar deadline={phase.deadline} fullMs={game.config.choiceMs} now={now} />
  )

  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="choice-panel"
      aria-labelledby="choice-heading"
      data-mine={mine ? '' : undefined}
      onFocus={() => (inside.current = true)}
      onBlur={(event) => {
        if (event.relatedTarget !== null && !event.currentTarget.contains(event.relatedTarget)) {
          inside.current = false
        }
      }}
    >
      <div className="window-top">
        <h2 id="choice-heading" className="choice-heading">
          {mine && choice ? summary.ask : summary.played}
        </h2>
        {timer}
      </div>
      {bar}
      {mine?.kind === 'cards' && choice ? (
        <MyPick
          cards={mine.cards}
          count={mine.count}
          played={summary.played}
          choice={choice}
          over={over}
        />
      ) : mine?.kind === 'rarity' && choice ? (
        <RarityPick options={mine.options} played={summary.played} choice={choice} over={over} />
      ) : (
        <p className="choice-waiting">{summary.waiting}</p>
      )}
      {summary.answered && <p className="choice-answered">{summary.answered}</p>}
    </section>
  )
}

function MyPick({
  cards,
  count,
  played,
  choice,
  over,
}: {
  cards: readonly CardData[]
  count: number
  played: string
  choice: ChoiceControls
  over: boolean
}) {
  const locked = choice.sending || choice.sent || over
  // A one-card pick swaps on a press, so only a bigger pick can be full.
  const full = count > 1 && choice.picked.length >= count
  const size = cards.length >= SMALL_FROM ? 'small' : 'normal'
  let state = `${choice.picked.length} of ${count} picked`
  if (choice.sent) state = 'Sent. Waiting for the cards to move…'
  return (
    <>
      <p className="choice-played">{played} At 0:00 a random pick is made for you.</p>
      <div className="choice-cards" role="group" aria-label="Cards to pick from">
        {cards.map((card) => (
          <Card
            key={card.id}
            cardId={card.id}
            kind={card.kind}
            art={card.art}
            size={size}
            named
            selected={choice.picked.includes(card.id)}
            disabled={locked}
            unavailable={full && !choice.picked.includes(card.id)}
            onClick={() => choice.toggle(card.id)}
          />
        ))}
      </div>
      <div className="choice-actions">
        <span className="choice-count">{state}</span>
        <button
          type="button"
          className="button button-small button-primary"
          disabled={!choice.ready || over}
          onClick={choice.confirm}
        >
          {choice.sending ? 'Sending…' : 'Confirm'}
        </button>
      </div>
    </>
  )
}

function RarityPick({
  options,
  played,
  choice,
  over,
}: {
  options: readonly Rarity[]
  played: string
  choice: ChoiceControls
  over: boolean
}) {
  const locked = choice.sending || choice.sent || over
  return (
    <>
      <p className="choice-played">
        {played} You keep stealing while the card matches. At 0:00 a random rarity is picked for
        you.
      </p>
      <div className="choice-rarities" role="group" aria-label="Rarities">
        {options.map((rarity) => (
          <button
            key={rarity}
            type="button"
            className="button button-small button-primary"
            data-rarity={rarity}
            disabled={locked}
            onClick={() => choice.pickRarity(rarity)}
          >
            {RARITY_NAMES[rarity]}
          </button>
        ))}
      </div>
      {(choice.sending || choice.sent) && (
        <p className="choice-count">
          {choice.sent ? 'Sent. Waiting for the cards to move…' : 'Sending…'}
        </p>
      )}
    </>
  )
}
