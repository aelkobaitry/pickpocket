import { CARD_DEFS } from '../game/index.js'
import type { LogEntry, PhaseView, PlayerView } from '../game/index.js'
import { ApiError } from '../live/index.js'
import { fakeGame } from '../test/fakeRoom'
import {
  alibiErrorText,
  canPlay,
  cancelCards,
  clockAnnouncement,
  clockText,
  logLines,
  logText,
  playErrorText,
  startPlay,
  turnClock,
  waitingText,
  windowClock,
  windowSummary,
} from './playText'

const NAMES = { fox: 'Fox', owl: 'Owl', cat: 'Cat', elk: 'Elk' }
const name = (kind: string) => CARD_DEFS.find((d) => d.kind === kind)!.name
const anOf = (word: string) => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`
const cardOf = (game: PlayerView, kind: string) => game.hand!.find((c) => c.kind === kind)!

// Fox has the turn and is the viewer unless a test says otherwise.
function game(overrides: Partial<PlayerView> = {}, you: string | null = 'fox') {
  return fakeGame(['fox', 'owl', 'cat', 'elk'], you, overrides)
}

describe('starting a play', () => {
  test('a card with no target is sent as it is', () => {
    const g = game()
    for (const kind of ['shakedown', 'watchdog', 'lie-low', 'alibi']) {
      const card = cardOf(g, kind)
      expect(startPlay(g, card.id)).toEqual({
        kind: 'send',
        action: { type: 'play', cardId: card.id },
      })
    }
  })

  test('a card that targets a player offers every other seat that is in and not shielded', () => {
    const g = game()
    g.seats[2].shielded = true
    g.seats[3] = { ...g.seats[3], out: true, cardCount: 0 }
    for (const kind of ['rummage', 'snatch', 'torch']) {
      const card = cardOf(g, kind)
      expect(startPlay(g, card.id)).toEqual({
        kind: 'pick',
        cardId: card.id,
        cardKind: kind,
        targets: ['owl'],
      })
    }
  })

  test('with nobody to target, the card can still be played', () => {
    const g = game()
    for (const seat of g.seats.slice(1)) seat.shielded = true
    const card = cardOf(g, 'snatch')
    expect(startPlay(g, card.id)).toEqual({
      kind: 'no-target',
      cardId: card.id,
      cardKind: 'snatch',
    })
  })

  test('only the turn seat plays, only in the play phase, and only its own cards', () => {
    const g = game()
    const card = g.hand![0]
    expect(canPlay(g)).toBe(true)
    expect(startPlay(g, 'c999')).toBeNull()

    const notMine = game({}, 'owl')
    expect(canPlay(notMine)).toBe(false)
    expect(startPlay(notMine, notMine.hand![0].id)).toBeNull()

    const played = { seat: 'fox', card }
    const phases: PhaseView[] = [
      { kind: 'window', played, alibis: [], deadline: 1 },
      { kind: 'choice', played, choices: [], deadline: 1 },
      { kind: 'over', winners: ['fox'], tie: false },
    ]
    for (const phase of phases) {
      expect(canPlay(game({ phase }))).toBe(false)
    }
    expect(canPlay(game({}, null))).toBe(false)
  })

  test('a second play of a Lie Low turn is a play like any other', () => {
    const g = game({ turn: { seat: 'fox', playsLeft: 2 } })
    expect(canPlay(g)).toBe(true)
    expect(startPlay(g, cardOf(g, 'watchdog').id)?.kind).toBe('send')
  })
})

describe('play errors', () => {
  test.each([
    [409, 'wrong-phase', 'You can’t play a card right now.'],
    [409, 'not-your-turn', 'It’s not your turn any more.'],
    [409, 'card-not-in-hand', 'That card isn’t in your hand any more.'],
    [409, 'illegal-target', 'That player can’t be targeted now. Pick someone else.'],
    [409, 'target-required', 'That card needs a player. Pick one.'],
    [409, 'game-over', 'The game is over.'],
    [409, 'something-new', 'That move isn’t allowed right now.'],
    [403, 'not-playing', 'You’re not playing in this game.'],
    [503, 'busy', 'The table is busy. Try that card again.'],
    [400, 'bad-request', 'Something went wrong at the table. Try that card again.'],
    [500, 'unknown', 'Something went wrong at the table. Try that card again.'],
  ])('%i %s', (status, code, text) => {
    expect(playErrorText(new ApiError(status, code))).toBe(text)
  })

  test('a network failure says the table can’t be reached', () => {
    expect(playErrorText(new TypeError('Failed to fetch'))).toBe(
      'Couldn’t play: the table can’t be reached. Check your connection and try again.',
    )
  })
})

describe('turn timer', () => {
  const play = (deadline: number) => ({ kind: 'play' as const, deadline })

  test('counts whole seconds down to the deadline, rounding up', () => {
    expect(turnClock(play(60_000), 0)).toEqual({ state: 'running', seconds: 60, urgent: false })
    expect(turnClock(play(60_000), 1)).toEqual({ state: 'running', seconds: 60, urgent: false })
    expect(turnClock(play(60_000), 1_000)).toEqual({ state: 'running', seconds: 59, urgent: false })
    expect(turnClock(play(60_000), 70_000)).toEqual({ state: 'running', seconds: 0, urgent: true })
  })

  test('is urgent for the last ten seconds', () => {
    expect(turnClock(play(11_000), 0).urgent).toBe(false)
    expect(turnClock(play(10_001), 0).urgent).toBe(false)
    expect(turnClock(play(10_000), 0).urgent).toBe(true)
  })

  test('reads as minutes and seconds', () => {
    expect(clockText(turnClock(play(60_000), 0))).toBe('1:00')
    expect(clockText(turnClock(play(42_000), 0))).toBe('0:42')
    expect(clockText(turnClock(play(5_000), 0))).toBe('0:05')
  })

  test('pauses during windows and choices, and stops when the game is over', () => {
    const played = { seat: 'fox', card: { id: 'c1', kind: 'snatch' } }
    const window = { kind: 'window' as const, played, alibis: [], deadline: 7_000 }
    const choice = { kind: 'choice' as const, played, choices: [], deadline: 15_000 }
    expect(turnClock(window, 0)).toEqual({ state: 'paused', seconds: 0, urgent: false })
    expect(clockText(turnClock(choice, 0))).toBe('Paused')
    const over = turnClock({ kind: 'over', winners: ['fox'], tie: false }, 0)
    expect(over.state).toBe('none')
    expect(clockText(over)).toBe('')
  })

  test('speaks only at 30 and 10 seconds, and only on your turn', () => {
    const at = (seconds: number, yours = true) =>
      clockAnnouncement(turnClock(play(seconds * 1000), 0), yours)
    expect(at(60)).toBe('')
    expect(at(31)).toBe('')
    expect(at(30)).toBe('30 seconds left to play')
    expect(at(11)).toBe('30 seconds left to play')
    expect(at(10)).toBe('10 seconds left to play')
    expect(at(1)).toBe('10 seconds left to play')
    expect(at(5, false)).toBe('')
  })
})

describe('waiting line', () => {
  const played = { seat: 'owl', card: { id: 'c50', kind: 'snatch' }, target: 'fox' }

  test('says whose card is awaited', () => {
    expect(waitingText(game(), NAMES)).toBe('Your turn: play a card.')
    expect(waitingText(game({ turn: { seat: 'fox', playsLeft: 2 } }), NAMES)).toBe(
      'Your turn: play a card. 2 plays left.',
    )
    expect(waitingText(game({}, 'owl'), NAMES)).toBe('Waiting for Fox to play a card…')
  })

  test('names the played card and the cancel card in a cancel window', () => {
    const cancel = CARD_DEFS.find((d) => d.effect.type === 'cancel')!.name
    const g = game({ phase: { kind: 'window', played, alibis: [], deadline: 1 } })
    expect(waitingText(g, NAMES)).toBe(
      `Owl played ${name('snatch')} at you. Waiting to see if anyone plays ${anOf(cancel)}…`,
    )
    const mine = game({
      phase: {
        kind: 'window',
        played: { seat: 'fox', card: played.card },
        alibis: [],
        deadline: 1,
      },
    })
    expect(waitingText(mine, NAMES)).toBe(
      `You played ${name('snatch')}. Waiting to see if anyone plays ${anOf(cancel)}…`,
    )
  })

  test('names who still has to pick in a choice', () => {
    const choice = (choices: { seat: string; count: number; answered: boolean }[]) =>
      game({ phase: { kind: 'choice', played, choices, deadline: 1 } })
    expect(waitingText(choice([{ seat: 'owl', count: 1, answered: false }]), NAMES)).toBe(
      'Waiting for Owl to pick 1 card…',
    )
    expect(waitingText(choice([{ seat: 'fox', count: 3, answered: false }]), NAMES)).toBe(
      'Waiting for you to pick 3 cards…',
    )
    expect(
      waitingText(
        choice([
          { seat: 'cat', count: 1, answered: false },
          { seat: 'elk', count: 1, answered: true },
          { seat: 'fox', count: 1, answered: false },
        ]),
        NAMES,
      ),
    ).toBe('Waiting for Cat and you to pick cards…')
  })
})

describe('event log', () => {
  const card = (kind: string) => ({ id: 'c70', kind })
  const line = (entry: LogEntry, you: string | null = 'fox') => logText(game({}, you), NAMES, entry)

  test('says who played what at whom, with "you" for yourself', () => {
    expect(line({ at: 0, type: 'play', seat: 'owl', card: card('snatch'), target: 'cat' })).toBe(
      `Owl played ${name('snatch')} at Cat.`,
    )
    expect(line({ at: 0, type: 'play', seat: 'owl', card: card('torch'), target: 'fox' })).toBe(
      `Owl played ${name('torch')} at you.`,
    )
    expect(line({ at: 0, type: 'play', seat: 'fox', card: card('lie-low') })).toBe(
      `You played ${name('lie-low')}.`,
    )
    expect(
      line({ at: 0, type: 'play', seat: 'cat', card: card('rummage'), target: 'owl', auto: true }),
    ).toBe(`Cat played ${name('rummage')} at Owl when time ran out.`)
    expect(line({ at: 0, type: 'play', seat: 'cat', card: card('snatch') })).toBe(
      `Cat played ${name('snatch')}. Nobody could be targeted.`,
    )
  })

  test('says what was cancelled and how many cards moved or burned, never which', () => {
    expect(line({ at: 0, type: 'alibi', seat: 'elk', card: card('alibi') })).toBe(
      `Elk played ${name('alibi')}.`,
    )
    expect(line({ at: 0, type: 'cancelled', seat: 'owl', card: card('torch') })).toBe(
      `Owl’s ${name('torch')} was cancelled.`,
    )
    expect(line({ at: 0, type: 'cancelled', seat: 'fox', card: card('torch') })).toBe(
      `Your ${name('torch')} was cancelled.`,
    )
    expect(line({ at: 0, type: 'took', seat: 'fox', from: 'owl', count: 2 })).toBe(
      'You took 2 cards from Owl.',
    )
    expect(line({ at: 0, type: 'took', seat: 'cat', from: 'fox', count: 1 })).toBe(
      'Cat took 1 card from you.',
    )
    const burned = [card('snatch'), card('alibi'), card('torch')]
    const text = line({ at: 0, type: 'burned', seat: 'owl', cards: burned })
    expect(text).toBe('3 of Owl’s cards were burned.')
    for (const c of burned) expect(text).not.toContain(name(c.kind))
    expect(line({ at: 0, type: 'burned', seat: 'fox', cards: burned.slice(0, 2) })).toBe(
      '2 of your cards were burned.',
    )
    expect(line({ at: 0, type: 'burned', seat: 'owl', cards: burned.slice(0, 1) })).toBe(
      '1 of Owl’s cards was burned.',
    )
    expect(line({ at: 0, type: 'burned', seat: 'fox', cards: burned.slice(0, 1) })).toBe(
      '1 of your cards was burned.',
    )
  })

  test('says who went out and who won', () => {
    expect(line({ at: 0, type: 'out', seats: ['owl'] })).toBe('Owl is out of cards.')
    expect(line({ at: 0, type: 'out', seats: ['fox'] })).toBe('You’re out of cards.')
    expect(line({ at: 0, type: 'out', seats: ['owl', 'fox', 'cat'] })).toBe(
      'You, Owl and Cat are out of cards.',
    )
    expect(line({ at: 0, type: 'over', winners: ['owl'], tie: false })).toBe('Owl won the game.')
    expect(line({ at: 0, type: 'over', winners: ['cat', 'fox'], tie: true })).toBe(
      'You and Cat tied.',
    )
  })

  test('a watcher sees everyone by name', () => {
    expect(line({ at: 0, type: 'took', seat: 'fox', from: 'owl', count: 2 }, null)).toBe(
      'Fox took 2 cards from Owl.',
    )
  })

  test('lists the newest lines first, skipping turn starts, up to the limit', () => {
    const log: LogEntry[] = [
      { at: 0, type: 'turn', seat: 'fox', drew: true },
      { at: 1, type: 'play', seat: 'fox', card: card('watchdog') },
      { at: 2, type: 'turn', seat: 'owl', drew: true },
      { at: 3, type: 'play', seat: 'owl', card: card('snatch'), target: 'cat' },
      { at: 4, type: 'took', seat: 'owl', from: 'cat', count: 2 },
      { at: 5, type: 'turn', seat: 'cat', drew: false },
    ]
    const g = game({ log })
    expect(logLines(g, NAMES)).toEqual([
      { key: '4', text: 'Owl took 2 cards from Cat.' },
      { key: '3', text: `Owl played ${name('snatch')} at Cat.` },
      { key: '1', text: `You played ${name('watchdog')}.` },
    ])
    expect(logLines(g, NAMES, 2).map((l) => l.key)).toEqual(['4', '3'])
    expect(logLines(game(), NAMES)).toEqual([])
  })
})

describe('the cancel window', () => {
  const C = name('alibi')
  const played = { seat: 'owl', card: { id: 'c90', kind: 'torch' }, target: 'fox' }
  const alibi = (seat: string, id: string) => ({ seat, card: { id, kind: 'alibi' } })
  const windowOf = (alibis: { seat: string; card: { id: string; kind: string } }[] = []) =>
    game({ phase: { kind: 'window', played, alibis, deadline: 7_000 } })

  test('a fresh window: the card stands and anyone holding a cancel card may answer', () => {
    expect(windowSummary(windowOf(), NAMES)).toEqual({
      played: `Owl played ${name('torch')} at you.`,
      stack: `No ${C} yet. Anyone holding ${anOf(C)} can cancel it.`,
      stands: true,
      alibis: 0,
      count: '',
      aim: `Owl’s ${name('torch')}`,
    })
  })

  test('one cancel: the card is cancelled, and the cancel can be cancelled', () => {
    expect(windowSummary(windowOf([alibi('fox', 'c91')]), NAMES)).toEqual({
      played: `Owl played ${name('torch')} at you.`,
      stack: `Cancelled by your ${C}. Anyone holding ${anOf(C)} can cancel the cancel.`,
      stands: false,
      alibis: 1,
      count: `1 ${C}`,
      aim: `your ${C}`,
    })
  })

  test('two cancels: the card stands again; three: cancelled again', () => {
    const two = windowSummary(windowOf([alibi('fox', 'c91'), alibi('cat', 'c92')]), NAMES)!
    expect(two.stands).toBe(true)
    expect(two.count).toBe(`2 ${C}s`)
    expect(two.stack).toBe(
      `Cat’s ${C} cancelled the cancel, so ${name('torch')} stands again. Anyone holding ${anOf(C)} can cancel it.`,
    )
    expect(two.aim).toBe(`Cat’s ${C}`)
    const three = windowSummary(
      windowOf([alibi('fox', 'c91'), alibi('cat', 'c92'), alibi('owl', 'c93')]),
      NAMES,
    )!
    expect(three.stands).toBe(false)
    expect(three.stack).toMatch(/^Cancelled by Owl’s /)
  })

  test('a card with nobody to target says so; outside a window there is no summary', () => {
    const g = game({
      phase: {
        kind: 'window',
        played: { seat: 'cat', card: played.card },
        alibis: [],
        deadline: 1,
      },
    })
    expect(windowSummary(g, NAMES)!.played).toBe(
      `Cat played ${name('torch')}. Nobody could be targeted.`,
    )
    expect(windowSummary(game(), NAMES)).toBeNull()
  })

  test('the countdown counts whole seconds up and the share of the window left', () => {
    const phase = windowOf().phase
    expect(windowClock(phase, 0, 7_000)).toEqual({ seconds: 7, left: 1 })
    expect(windowClock(phase, 3_500, 7_000)).toEqual({ seconds: 4, left: 0.5 })
    expect(windowClock(phase, 9_000, 7_000)).toEqual({ seconds: 0, left: 0 })
    // A fresh window after a cancel can run past the original length; the bar stays full.
    expect(windowClock(phase, 0, 5_000)).toEqual({ seconds: 7, left: 1 })
    expect(windowClock(game().phase, 0, 7_000)).toBeNull()
  })

  test('only a seated player still in, holding a cancel card, during a window, can answer', () => {
    const g = windowOf()
    expect(cancelCards(g)).toEqual([cardOf(g, 'alibi')])
    expect(cancelCards(game())).toEqual([])
    const out = windowOf()
    out.seats[0].out = true
    expect(cancelCards(out)).toEqual([])
    const none = windowOf()
    none.hand = none.hand!.filter((c) => c.kind !== 'alibi')
    expect(cancelCards(none)).toEqual([])
    expect(cancelCards(game({ phase: windowOf().phase }, null))).toEqual([])
    const unknown = windowOf()
    unknown.hand!.push({ id: 'c99', kind: 'not-yet-made' })
    expect(cancelCards(unknown)).toHaveLength(1)
  })

  test('a cancel in the log names what it cancelled', () => {
    const log: LogEntry[] = [
      { at: 0, type: 'turn', seat: 'owl', drew: true },
      { at: 1, type: 'play', ...played },
      { at: 2, type: 'alibi', ...alibi('fox', 'c91') },
      { at: 3, type: 'alibi', ...alibi('cat', 'c92') },
    ]
    const g = game({ log })
    expect(logLines(g, NAMES).map((l) => l.text)).toEqual([
      `Cat played ${C} to cancel your ${C}.`,
      `You played ${C} to cancel Owl’s ${name('torch')}.`,
      `Owl played ${name('torch')} at you.`,
    ])
  })

  test.each([
    [409, 'wrong-phase', `Too late: the countdown ran out before your ${C} arrived.`],
    [409, 'card-not-in-hand', `That ${C} isn’t in your hand any more.`],
    [409, 'not-a-cancel-card', 'That card can’t cancel anything.'],
    [409, 'seat-out', 'You’re out of this game.'],
    [409, 'game-over', 'The game is over.'],
    [409, 'something-new', `Your ${C} isn’t allowed right now.`],
    [403, 'not-playing', 'You’re not playing in this game.'],
    [401, 'unknown-token', 'The table no longer knows this browser.'],
    [503, 'busy', `The table is busy. Try your ${C} again.`],
    [500, 'server-error', `Something went wrong at the table. Try your ${C} again.`],
  ])('cancel errors in plain words: %i %s', (status, code, text) => {
    expect(alibiErrorText(new ApiError(status, code))).toBe(text)
  })

  test('a cancel that never reached the table says so', () => {
    expect(alibiErrorText(new TypeError('Failed to fetch'))).toBe(
      `Couldn’t play your ${C}: the table can’t be reached. Check your connection and try again.`,
    )
  })
})
