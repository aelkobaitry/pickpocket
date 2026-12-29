import { CARD_DEFS, needsSecondTarget } from '../game/index.js'
import type { ChoiceView, LogEntry, MyChoiceView, PhaseView, PlayerView } from '../game/index.js'
import { ApiError } from '../live/index.js'
import { fakeGame, strikeOf } from '../test/fakeRoom'
import {
  aimText,
  alibiErrorText,
  answerCardIds,
  canPlay,
  cancelCards,
  choiceClock,
  choiceErrorText,
  choiceLength,
  choiceSummary,
  clockAnnouncement,
  counterCards,
  counterErrorText,
  clockText,
  logLines,
  logParts,
  partnerErrorText,
  playErrorText,
  secondsLeftText,
  startPlay,
  textOf,
  turnClock,
  waitingText,
  windowClock,
  windowSummary,
} from './playText'

// A line as it reads, without its colours.
const logText = (...args: Parameters<typeof logParts>) => {
  const parts = logParts(...args)
  return parts && textOf(parts)
}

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
    for (const kind of ['city-tax', 'giant-shield', 'scavenge', 'decoy-trap']) {
      const card = cardOf(g, kind)
      expect(startPlay(g, card.id)).toEqual({
        kind: 'send',
        action: { type: 'play', cardId: card.id },
      })
    }
  })

  test('a card that targets a player offers every other seat that is in and not shielded', () => {
    const shielded = game()
    shielded.seats[2].shielded = true
    const out = game()
    out.seats[2] = { ...out.seats[2], out: true, cardCount: 0 }
    for (const g of [shielded, out]) {
      for (const kind of ['pickpocket', 'burgle', 'burn']) {
        const card = cardOf(g, kind)
        expect(startPlay(g, card.id)).toEqual({
          kind: 'pick',
          cardId: card.id,
          cardKind: kind,
          targets: ['owl', 'elk'],
        })
      }
    }
  })

  const TARGETED = CARD_DEFS.filter((def) => def.targeting === 'player').map((def) => def.kind)
  const twoPlayers = () => fakeGame(['fox', 'owl'], 'fox')
  const onePlayerLeft = () => {
    const g = game()
    for (const i of [2, 3]) g.seats[i] = { ...g.seats[i], out: true, cardCount: 0 }
    return g
  }
  const oneUnshielded = () => {
    const g = game()
    for (const i of [2, 3]) g.seats[i].shielded = true
    return g
  }

  test.each([
    ['in a game of two', twoPlayers],
    ['with one other player left', onePlayerLeft],
    ['with one unshielded player among several', oneUnshielded],
  ])('%s, every card that targets a player goes to that one unasked', (_, only) => {
    for (const kind of TARGETED) {
      const g = { ...only(), hand: [{ id: 'c1', kind }] }
      const second = needsSecondTarget(kind) ? { secondTarget: 'owl' } : {}
      expect(startPlay(g, 'c1')).toEqual({
        kind: 'send',
        action: { type: 'play', cardId: 'c1', target: 'owl', ...second },
      })
    }
  })

  test('with nobody to target, the card can still be played', () => {
    const g = game()
    for (const seat of g.seats.slice(1)) seat.shielded = true
    const card = cardOf(g, 'burgle')
    expect(startPlay(g, card.id)).toEqual({
      kind: 'no-target',
      cardId: card.id,
      cardKind: 'burgle',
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
      { kind: 'choice', played, strike: strikeOf(played), choices: [], deadline: 1 },
      { kind: 'over', winners: ['fox'], tie: false },
    ]
    for (const phase of phases) {
      expect(canPlay(game({ phase }))).toBe(false)
    }
    expect(canPlay(game({}, null))).toBe(false)
  })

  test('a second play and an optional play are plays like any other', () => {
    const optional = game({ phase: { kind: 'play', deadline: 1, optional: true } })
    expect(canPlay(optional)).toBe(true)
    expect(startPlay(optional, cardOf(optional, 'giant-shield').id)?.kind).toBe('send')
  })

  test('a second play of a two-play turn is a play like any other', () => {
    const g = game({ turn: { seat: 'fox', bonusPlays: 1 } })
    expect(canPlay(g)).toBe(true)
    expect(startPlay(g, cardOf(g, 'giant-shield').id)?.kind).toBe('send')
  })
})

describe('play errors', () => {
  test.each([
    [409, 'wrong-phase', 'You can’t play a card right now.'],
    [409, 'not-your-turn', 'It’s not your turn any more.'],
    [409, 'card-not-in-hand', 'That card isn’t in your hand any more.'],
    [409, 'illegal-target', 'That player can’t be targeted now. Pick someone else.'],
    [409, 'target-required', 'That card needs a player. Pick one.'],
    [409, 'must-play', 'You still have to play a card this turn.'],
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

  test('shows nothing during windows and choices, which count down themselves, or once over', () => {
    const played = { seat: 'fox', card: { id: 'c1', kind: 'burgle' } }
    const window = { kind: 'window' as const, played, alibis: [], deadline: 7_000 }
    const choice = {
      kind: 'choice' as const,
      played,
      strike: strikeOf(played),
      choices: [],
      deadline: 15_000,
    }
    const over = { kind: 'over' as const, winners: ['fox'], tie: false }
    for (const phase of [window, choice, over]) {
      expect(turnClock(phase, 0)).toEqual({ state: 'none', seconds: 0, urgent: false })
      expect(clockText(turnClock(phase, 0))).toBe('')
    }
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
  const played = { seat: 'owl', card: { id: 'c50', kind: 'burgle' }, target: 'fox' }

  test('says whose card is awaited', () => {
    expect(waitingText(game(), NAMES)).toBe('Your turn: play a card.')
    expect(waitingText(game({ turn: { seat: 'fox', bonusPlays: 1 } }), NAMES)).toBe(
      'Your turn: play a card. You may play 1 more after it.',
    )
    expect(waitingText(game({}, 'owl'), NAMES)).toBe('Waiting for Fox to play a card…')
  })

  test('says an optional play may be used or ended', () => {
    const phase = { kind: 'play' as const, deadline: 1, optional: true as const }
    expect(waitingText(game({ phase }), NAMES)).toBe('You may play another card, or end your turn.')
    expect(waitingText(game({ phase }, 'owl'), NAMES)).toBe(
      'Waiting for Fox to play another card or end their turn…',
    )
  })

  test('names who still has to pick in a choice', () => {
    const choice = (choices: ChoiceView[]) =>
      game({ phase: { kind: 'choice', played, strike: strikeOf(played), choices, deadline: 1 } })
    expect(
      waitingText(
        choice([{ seat: 'owl', kind: 'cards' as const, count: 1, own: false, answered: false }]),
        NAMES,
      ),
    ).toBe('Waiting for Owl to pick 1 card…')
    expect(
      waitingText(
        choice([{ seat: 'fox', kind: 'cards' as const, count: 3, own: false, answered: false }]),
        NAMES,
      ),
    ).toBe('Waiting for you to pick 3 cards…')
    expect(
      waitingText(
        choice([
          { seat: 'cat', kind: 'cards' as const, count: 1, own: false, answered: false },
          { seat: 'elk', kind: 'cards' as const, count: 1, own: false, answered: true },
          { seat: 'fox', kind: 'cards' as const, count: 1, own: false, answered: false },
        ]),
        NAMES,
      ),
    ).toBe('Waiting for Cat and you to each pick 1 card…')
    expect(
      waitingText(
        choice([{ seat: 'cat', kind: 'cards' as const, count: 1, own: false, answered: true }]),
        NAMES,
      ),
    ).toBe('Waiting for the cards to move…')
  })
})

describe('a choice', () => {
  const choiceOf = (
    played: { seat: string; card: { id: string; kind: string }; target?: string },
    choices: ChoiceView[],
    you: string | null,
    mine?: MyChoiceView,
  ) =>
    game(
      {
        phase: {
          kind: 'choice',
          played,
          strike: strikeOf(played),
          choices,
          deadline: 15_000,
          ...(mine ? { mine } : {}),
        },
      },
      you,
    )
  const pickpocket = { seat: 'fox', card: { id: 'c90', kind: 'pickpocket' }, target: 'owl' }
  const cityTax = { seat: 'owl', card: { id: 'c90', kind: 'city-tax' } }
  const burn = { seat: 'owl', card: { id: 'c90', kind: 'burn' }, target: 'cat' }
  const hidden = [
    { id: 'c3', kind: 'burn' },
    { id: 'c8', kind: 'decoy-trap' },
  ]

  test('the picker of a take is asked to pick from the other hand; the rest wait', () => {
    const picker = choiceOf(
      pickpocket,
      [{ seat: 'fox', kind: 'cards' as const, count: 1, own: false, answered: false }],
      'fox',
      { kind: 'cards', count: 1, from: 'owl', cards: hidden },
    )
    expect(choiceSummary(picker, NAMES)).toEqual({
      played: `You played ${name('pickpocket')} at Owl.`,
      ask: 'Pick 1 card to take from Owl’s hand.',
      waiting: 'Waiting for you to pick 1 card to take from Owl’s hand…',
      answered: '',
    })
    const choices = [{ seat: 'fox', kind: 'cards' as const, count: 1, own: false, answered: false }]
    expect(choiceSummary(choiceOf(pickpocket, choices, 'owl'), NAMES)).toMatchObject({
      played: `Fox played ${name('pickpocket')} at you.`,
      ask: null,
      waiting: 'Waiting for Fox to pick 1 card to take from your hand…',
    })
    expect(choiceSummary(choiceOf(pickpocket, choices, null), NAMES)?.waiting).toBe(
      'Waiting for Fox to pick 1 card to take from Owl’s hand…',
    )
  })

  test('givers are asked to give to the player, and everyone sees who has picked', () => {
    const choices = [
      { seat: 'fox', kind: 'cards' as const, count: 1, own: false, answered: false },
      { seat: 'cat', kind: 'cards' as const, count: 1, own: false, answered: true },
      { seat: 'elk', kind: 'cards' as const, count: 1, own: false, answered: false },
    ]
    const giver = choiceOf(cityTax, choices, 'fox', {
      kind: 'cards',
      count: 1,
      from: 'fox',
      cards: hidden,
    })
    expect(choiceSummary(giver, NAMES)).toEqual({
      played: `Owl played ${name('city-tax')}.`,
      ask: 'Pick 1 card to give to Owl.',
      waiting: 'Waiting for you and Elk to each pick 1 card to give to Owl…',
      answered: 'Cat has picked.',
    })
    const after = choices.map((c) => (c.seat === 'fox' ? { ...c, answered: true } : c))
    expect(choiceSummary(choiceOf(cityTax, after, 'owl'), NAMES)).toMatchObject({
      waiting: 'Waiting for Elk to pick 1 card to give to you…',
      answered: 'Fox and Cat have picked.',
    })
    expect(choiceSummary(choiceOf(cityTax, after, 'fox'), NAMES)?.answered).toBe(
      'You and Cat have picked.',
    )
  })

  test('the Looting Spree player is asked for a rarity; the rest wait without seeing it', () => {
    const loot = { seat: 'fox', card: { id: 'c90', kind: 'looting-spree' }, target: 'cat' }
    const choices = [
      { seat: 'fox', kind: 'rarity' as const, count: 1, own: false, answered: false },
    ]
    const options = ['common', 'rare', 'legendary'] as const
    const thief = choiceOf(loot, choices, 'fox', {
      kind: 'rarity',
      from: 'cat',
      options: [...options],
    })
    expect(choiceSummary(thief, NAMES)).toEqual({
      played: `You played ${name('looting-spree')} at Cat.`,
      ask: 'Pick a rarity to loot from Cat’s hand.',
      waiting: 'Waiting for you to pick a rarity to loot from Cat’s hand…',
      answered: '',
    })
    expect(choiceSummary(choiceOf(loot, choices, 'cat'), NAMES)).toMatchObject({
      ask: null,
      waiting: 'Waiting for Fox to pick a rarity to loot from your hand…',
    })
  })

  test('a face-down pick asks the picker for places; everyone else sees who picks from whom', () => {
    const burgle = { seat: 'fox', card: { id: 'c90', kind: 'burgle' }, target: 'owl' }
    const choices = [
      { seat: 'fox', kind: 'blind' as const, count: 2, own: false, answered: false, from: 'owl' },
    ]
    const picker = choiceOf(burgle, choices, 'fox', {
      kind: 'blind',
      picks: [{ from: 'owl', count: 2, size: 7 }],
      discard: false,
    })
    expect(choiceSummary(picker, NAMES)).toEqual({
      played: `You played ${name('burgle')} at Owl.`,
      ask: 'Pick 2 cards from Owl’s hand.',
      waiting: 'You are picking from Owl’s hand…',
      answered: '',
    })
    expect(choiceSummary(choiceOf(burgle, choices, 'owl'), NAMES)).toMatchObject({
      ask: null,
      waiting: 'Fox is picking from your hand…',
    })
    expect(choiceSummary(choiceOf(burgle, choices, 'cat'), NAMES)?.waiting).toBe(
      'Fox is picking from Owl’s hand…',
    )
    const discards = [{ ...choices[0], count: 3, discard: true as const }]
    const burner = choiceOf({ ...burn, seat: 'fox', target: 'owl' }, discards, 'fox', {
      kind: 'blind',
      picks: [{ from: 'owl', count: 3, size: 7 }],
      discard: true,
    })
    expect(choiceSummary(burner, NAMES)?.ask).toBe('Pick 3 cards from Owl’s hand to discard.')
    expect(choiceSummary(choiceOf(burn, discards, null), NAMES)?.waiting).toBe(
      'Fox is picking from Owl’s hand to discard…',
    )
  })

  test('a Corpse Explosion round names its number and picks from each player', () => {
    const boom = { seat: 'fox', card: { id: 'c90', kind: 'corpse-explosion' } }
    const blind = (from: string, answered = false) => ({
      seat: 'fox',
      kind: 'blind' as const,
      count: 1,
      own: false,
      answered,
      from,
      discard: true as const,
    })
    const choices = [blind('owl'), blind('cat', true), blind('elk')]
    const mine: MyChoiceView = {
      kind: 'blind',
      picks: [
        { from: 'owl', count: 1, size: 4 },
        { from: 'elk', count: 1, size: 2 },
      ],
      discard: true,
    }
    const round = (you: string, view?: MyChoiceView) => {
      const g = choiceOf(boom, choices, you, view)
      if (g.phase.kind === 'choice') g.phase.round = 2
      return choiceSummary(g, NAMES)
    }
    expect(round('fox', mine)).toMatchObject({
      ask: 'Explosion 2: pick 1 card from each player to discard.',
      waiting: 'Explosion 2: you are picking from Owl’s and Elk’s hands to discard…',
      answered: '',
    })
    expect(round('owl')?.waiting).toBe(
      'Explosion 2: Fox is picking from your and Elk’s hands to discard…',
    )
  })

  test('Looting Spree asks again after a pull that matched', () => {
    const loot = { seat: 'fox', card: { id: 'c90', kind: 'looting-spree' }, target: 'cat' }
    const choices = [
      { seat: 'fox', kind: 'rarity' as const, count: 1, own: false, answered: false },
    ]
    const options = ['common', 'rare', 'legendary'] as const
    const ask = (you: string, again: boolean) => {
      const g = choiceOf(loot, choices, you, {
        kind: 'rarity',
        from: 'cat',
        options: [...options],
      })
      if (again && g.phase.kind === 'choice') g.phase.again = true
      g.log = [{ at: 1, type: 'took', seat: 'fox', from: 'cat', count: 1 }]
      return choiceSummary(g, NAMES)
    }
    expect(ask('fox', true)?.ask).toBe('It matched. Pick a rarity again to loot from Cat’s hand.')
    expect(ask('cat', true)?.waiting).toBe(
      'Waiting for Fox to pick a rarity again to loot from your hand…',
    )
    // The second strike of a doubled Looting Spree opens on a pull from the first.
    expect(ask('fox', false)?.ask).toBe('Pick a rarity to loot from Cat’s hand.')
    expect(ask('cat', false)?.waiting).toBe(
      'Waiting for Fox to pick a rarity to loot from your hand…',
    )
  })

  test('nothing in the summary names a card the view keeps from the viewer', () => {
    const choices = [{ seat: 'fox', kind: 'cards' as const, count: 1, own: false, answered: false }]
    for (const you of ['owl', 'cat', null]) {
      const text = JSON.stringify(choiceSummary(choiceOf(pickpocket, choices, you), NAMES))
      for (const kind of ['burn', 'decoy-trap']) expect(text).not.toContain(name(kind))
    }
    expect(choiceSummary(game(), NAMES)).toBeNull()
  })

  test('a pick from your own hand or a face-up look at another hand runs longer', () => {
    const config = game().config
    const choosing = (own: boolean) =>
      choiceOf(
        cityTax,
        [{ seat: 'fox', kind: 'cards' as const, count: 1, own, answered: false }],
        'fox',
      )
    expect(choiceLength(choosing(true))).toBe(config.ownChoiceMs)
    expect(choiceLength(choosing(false))).toBe(config.faceUpChoiceMs)
    const faceDown = choiceOf(
      cityTax,
      [{ seat: 'fox', kind: 'blind' as const, count: 1, own: false, answered: false, from: 'owl' }],
      'fox',
    )
    expect(choiceLength(faceDown)).toBe(config.choiceMs)
    expect(choiceLength(game())).toBe(config.choiceMs)
    expect(secondsLeftText(1)).toBe('1 second left')
    expect(secondsLeftText(59)).toBe('59 seconds left')
    expect(secondsLeftText(60)).toBe('1 minute left')
    expect(secondsLeftText(299)).toBe('4 minutes 59 seconds left')
    expect(secondsLeftText(300)).toBe('5 minutes left')
  })

  test('a choice left only to away players runs on the bot delay', () => {
    const config = game().config
    const givers = (answered: boolean) => [
      { seat: 'fox', kind: 'cards' as const, count: 1, own: true, answered },
      { seat: 'cat', kind: 'cards' as const, count: 1, own: true, answered: false },
    ]
    const awayAt = (g: PlayerView, ids: string[]) => ({
      ...g,
      seats: g.seats.map((s) => (ids.includes(s.id) ? { ...s, away: true } : s)),
    })
    expect(choiceLength(awayAt(choiceOf(cityTax, givers(false), 'elk'), ['fox', 'cat']))).toBe(
      config.botDelayMs,
    )
    expect(choiceLength(awayAt(choiceOf(cityTax, givers(true), 'elk'), ['cat']))).toBe(
      config.botDelayMs,
    )
    expect(choiceLength(awayAt(choiceOf(cityTax, givers(false), 'elk'), ['cat']))).toBe(
      config.ownChoiceMs,
    )
  })

  test('the countdown runs on the given clock against the full choice', () => {
    const phase = choiceOf(burn, [], 'fox').phase
    expect(choiceClock(phase, 0, 15_000)).toEqual({ seconds: 15, left: 1, ms: 15_000 })
    expect(choiceClock(phase, 7_500, 15_000)).toEqual({ seconds: 8, left: 0.5, ms: 7_500 })
    expect(choiceClock(phase, 20_000, 15_000)).toEqual({ seconds: 0, left: 0, ms: 0 })
    expect(choiceClock({ kind: 'play', deadline: 1 }, 0, 15_000)).toBeNull()
  })

  test.each([
    [
      new ApiError(409, 'wrong-phase'),
      'Too late: time ran out, so a random pick was made for you.',
    ],
    [new ApiError(409, 'not-your-choice'), 'There’s nothing for you to pick now.'],
    [new ApiError(409, 'wrong-count'), 'Pick exactly the number of cards asked for.'],
    [new ApiError(409, 'duplicate-card'), 'Pick each card only once.'],
    [new ApiError(409, 'bad-rarity'), 'Pick one of the three rarities.'],
    [new ApiError(409, 'card-not-in-hand'), 'Those cards aren’t there any more.'],
    [new ApiError(409, 'something-new'), 'Your pick isn’t allowed right now.'],
    [new ApiError(503, 'busy'), 'The table is busy. Confirm your pick again.'],
    [
      new ApiError(500, 'server-error'),
      'Something went wrong at the table. Confirm your pick again.',
    ],
    [
      new TypeError('Failed to fetch'),
      'Couldn’t send your pick: the table can’t be reached. Check your connection and try again.',
    ],
  ])('a refused pick says why (%#)', (error, text) => {
    expect(choiceErrorText(error)).toBe(text)
  })
})

describe('event log', () => {
  const card = (kind: string) => ({ id: 'c70', kind })
  const line = (entry: LogEntry, you: string | null = 'fox') => logText(game({}, you), NAMES, entry)

  test('says who played what at whom, with "you" for yourself', () => {
    expect(line({ at: 0, type: 'play', seat: 'owl', card: card('burgle'), target: 'cat' })).toBe(
      `Owl played ${name('burgle')} at Cat.`,
    )
    expect(line({ at: 0, type: 'play', seat: 'owl', card: card('burn'), target: 'fox' })).toBe(
      `Owl played ${name('burn')} at you.`,
    )
    expect(line({ at: 0, type: 'play', seat: 'fox', card: card('scavenge') })).toBe(
      `You played ${name('scavenge')}.`,
    )
    expect(
      line({
        at: 0,
        type: 'play',
        seat: 'cat',
        card: card('pickpocket'),
        target: 'owl',
        auto: true,
      }),
    ).toBe(`Cat played ${name('pickpocket')} at Owl when time ran out.`)
    expect(line({ at: 0, type: 'play', seat: 'cat', card: card('burgle') })).toBe(
      `Cat played ${name('burgle')}. Nobody could be targeted.`,
    )
  })

  test('numbers each Corpse Explosion round', () => {
    const boom = card('corpse-explosion')
    expect(line({ at: 0, type: 'explosion', seat: 'fox', card: boom, round: 1 })).toBe(
      `Explosion 1: Your ${name('corpse-explosion')} goes off.`,
    )
    expect(line({ at: 0, type: 'explosion', seat: 'owl', card: boom, round: 3 })).toBe(
      `Explosion 3: Owl’s ${name('corpse-explosion')} goes off again.`,
    )
  })

  test('says what was cancelled, how many cards moved and which burned', () => {
    expect(line({ at: 0, type: 'alibi', seat: 'elk', card: card('decoy-trap') })).toBe(
      `Elk played ${name('decoy-trap')}.`,
    )
    expect(line({ at: 0, type: 'cancelled', seat: 'owl', card: card('burn') })).toBe(
      `Owl’s ${name('burn')} was cancelled.`,
    )
    expect(line({ at: 0, type: 'cancelled', seat: 'fox', card: card('burn') })).toBe(
      `Your ${name('burn')} was cancelled.`,
    )
    expect(line({ at: 0, type: 'took', seat: 'fox', from: 'owl', count: 2 })).toBe(
      'You took 2 cards from Owl.',
    )
    expect(line({ at: 0, type: 'took', seat: 'cat', from: 'fox', count: 1 })).toBe(
      'Cat took a card from you.',
    )
    expect(line({ at: 0, type: 'took', seat: 'fox', from: 'cat', count: 1 })).toBe(
      'You took a card from Cat.',
    )
    const burned = [card('burgle'), card('decoy-trap'), card('burn')]
    expect(line({ at: 0, type: 'burned', seat: 'owl', cards: burned })).toBe(
      `Owl lost 3 cards to the discard pile: ${name('burgle')}, ${name('decoy-trap')} and ${name('burn')}.`,
    )
    expect(line({ at: 0, type: 'burned', seat: 'fox', cards: burned.slice(0, 2) })).toBe(
      `You lost 2 cards to the discard pile: ${name('burgle')} and ${name('decoy-trap')}.`,
    )
    expect(line({ at: 0, type: 'burned', seat: 'owl', cards: burned.slice(0, 1) })).toBe(
      `Owl lost 1 card to the discard pile: ${name('burgle')}.`,
    )
  })

  test('names the cards you took or drew, which only your view carries', () => {
    const got = [card('purify'), card('raise-dead')]
    expect(line({ at: 0, type: 'took', seat: 'fox', from: 'owl', count: 2, cards: got })).toBe(
      `You took 2 cards from Owl: ${name('purify')} and ${name('raise-dead')}.`,
    )
    expect(line({ at: 0, type: 'drew', seat: 'fox', count: 2, cards: got })).toBe(
      `You drew 2 cards from the discard pile: ${name('purify')} and ${name('raise-dead')}.`,
    )
    expect(line({ at: 0, type: 'drew', seat: 'owl', count: 1 })).toBe(
      'Owl drew a card from the discard pile.',
    )
  })

  test('says who ended their turn, or whose ran out', () => {
    expect(line({ at: 0, type: 'pass', seat: 'fox' })).toBe('You ended your turn.')
    expect(line({ at: 0, type: 'pass', seat: 'owl' })).toBe('Owl ended their turn.')
    expect(line({ at: 0, type: 'pass', seat: 'owl', auto: true })).toBe(
      'Owl’s turn ended when time ran out.',
    )
    expect(line({ at: 0, type: 'pass', seat: 'fox', auto: true })).toBe(
      'Your turn ended when time ran out.',
    )
  })

  test('cards a collect card brings in read as given, from every side', () => {
    const log: LogEntry[] = [
      { at: 0, type: 'play', seat: 'owl', card: card('city-tax') },
      { at: 1, type: 'alibi', seat: 'cat', card: card('decoy-trap') },
      { at: 2, type: 'alibi', seat: 'elk', card: card('decoy-trap') },
      { at: 3, type: 'took', seat: 'owl', from: 'fox', count: 1 },
      { at: 4, type: 'took', seat: 'owl', from: 'cat', count: 1 },
      { at: 5, type: 'play', seat: 'fox', card: card('pickpocket'), target: 'owl' },
      { at: 6, type: 'took', seat: 'fox', from: 'owl', count: 1 },
    ]
    const lines = (you: string | null) =>
      logLines(game({ log }, you), NAMES, 10).map((l) => textOf(l.parts))
    expect(lines('fox').slice(0, 4)).toEqual([
      'You took a card from Owl.',
      `You played ${name('pickpocket')} at Owl.`,
      'Cat gave Owl a card.',
      'You gave Owl a card.',
    ])
    expect(lines('owl').slice(2, 4)).toEqual(['Cat gave you a card.', 'Fox gave you a card.'])
    expect(lines(null)[0]).toBe('Fox took a card from Owl.')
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
      { at: 1, type: 'play', seat: 'fox', card: card('giant-shield') },
      { at: 2, type: 'turn', seat: 'owl', drew: true },
      { at: 3, type: 'play', seat: 'owl', card: card('burgle'), target: 'cat' },
      { at: 4, type: 'took', seat: 'owl', from: 'cat', count: 2 },
      { at: 5, type: 'turn', seat: 'cat', drew: false },
    ]
    const g = game({ log })
    expect(logLines(g, NAMES).map(({ key, parts }) => ({ key, text: textOf(parts) }))).toEqual([
      { key: '4', text: 'Owl took 2 cards from Cat.' },
      { key: '3', text: `Owl played ${name('burgle')} at Cat.` },
      { key: '1', text: `You played ${name('giant-shield')}.` },
    ])
    expect(logLines(g, NAMES, 2).map((l) => l.key)).toEqual(['4', '3'])
    expect(logLines(game(), NAMES)).toEqual([])
  })
})

describe('the names and card titles in a line', () => {
  const pieces = (entry: LogEntry, log = [entry]) =>
    logParts(game({ log }), NAMES, entry)!.filter((part) => typeof part !== 'string')
  const you = (text: string) => ({ who: 'you', text })
  const other = (text: string) => ({ who: 'other', text })
  const title = (kind: string) => ({ kind, text: name(kind) })
  const play = (seat: string, kind: string, target?: string): LogEntry => ({
    at: 1,
    type: 'play',
    seat,
    card: { id: `c-${seat}`, kind },
    target,
  })

  test('are told apart: yours, others’ and each card’s', () => {
    expect(pieces(play('owl', 'burgle', 'fox'))).toEqual([
      other('Owl'),
      title('burgle'),
      you('you'),
    ])
    const alibi: LogEntry = {
      at: 2,
      type: 'alibi',
      seat: 'fox',
      card: { id: 'c1', kind: 'decoy-trap' },
    }
    expect(pieces(alibi, [play('owl', 'burgle', 'fox'), alibi])).toEqual([
      you('You'),
      title('decoy-trap'),
      other('Owl’s'),
      title('burgle'),
    ])
  })

  test('are told apart in a list too', () => {
    const cards = ['scavenge', 'burgle'].map((kind, i) => ({ id: `b${i}`, kind }))
    expect(logParts(game(), NAMES, { at: 1, type: 'burned', seat: 'cat', cards })).toEqual([
      other('Cat'),
      ' lost ',
      '2 cards',
      ' to the discard pile: ',
      title('scavenge'),
      ' and ',
      title('burgle'),
      '.',
    ])
    expect(pieces({ at: 1, type: 'out', seats: ['owl', 'fox'] })).toEqual([
      you('You'),
      other('Owl'),
    ])
    expect(pieces({ at: 1, type: 'out', seats: ['fox'] })).toEqual([you('You’re')])
  })
})

describe('the cancel window', () => {
  const C = name('decoy-trap')
  const played = { seat: 'owl', card: { id: 'c90', kind: 'burn' }, target: 'fox' }
  const alibi = (seat: string, id: string) => ({ seat, card: { id, kind: 'decoy-trap' } })
  const windowOf = (alibis: { seat: string; card: { id: string; kind: string } }[] = []) =>
    game({ phase: { kind: 'window', played, alibis, deadline: 7_000 } })

  test('a fresh window: the card stands and anyone holding a cancel card may answer', () => {
    expect(windowSummary(windowOf(), NAMES)).toEqual({
      played: `Owl played ${name('burn')} at you.`,
      stack: `No ${C} yet.`,
      answer: `Anyone holding ${anOf(C)} can cancel it.`,
      state: 'stands',
      stands: true,
      alibis: 0,
      count: '',
      aim: `Owl’s ${name('burn')}`,
      turn: `turns Owl’s ${name('burn')} back on them`,
    })
  })

  test('one cancel: the card is cancelled, and the cancel can be cancelled', () => {
    expect(windowSummary(windowOf([alibi('fox', 'c91')]), NAMES)).toEqual({
      played: `Owl played ${name('burn')} at you.`,
      stack: `Cancelled by your ${C}.`,
      answer: `Anyone holding ${anOf(C)} can cancel the cancel.`,
      state: 'cancelled',
      stands: false,
      alibis: 1,
      count: `1 ${C}`,
      aim: `your ${C}`,
      turn: `turns Owl’s ${name('burn')} back on them`,
    })
  })

  test('two cancels: the card stands again; three: cancelled again', () => {
    const two = windowSummary(windowOf([alibi('fox', 'c91'), alibi('cat', 'c92')]), NAMES)!
    expect(two.stands).toBe(true)
    expect(two.count).toBe(`2 ${C}s`)
    expect(two.stack).toBe(`Cat’s ${C} cancelled the cancel, so ${name('burn')} stands again.`)
    expect(two.answer).toBe(`Anyone holding ${anOf(C)} can cancel it.`)
    expect(two.aim).toBe(`Cat’s ${C}`)
    const three = windowSummary(
      windowOf([alibi('fox', 'c91'), alibi('cat', 'c92'), alibi('owl', 'c93')]),
      NAMES,
    )!
    expect(three.stands).toBe(false)
    expect(three.answer).toBe(`Anyone holding ${anOf(C)} can cancel the cancel.`)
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
      `Cat played ${name('burn')}. Nobody could be targeted.`,
    )
    expect(windowSummary(game(), NAMES)).toBeNull()
  })

  test('the countdown counts whole seconds up and the share of the window left', () => {
    const phase = windowOf().phase
    expect(windowClock(phase, 0, 7_000)).toEqual({ seconds: 7, left: 1, ms: 7_000 })
    expect(windowClock(phase, 3_500, 7_000)).toEqual({ seconds: 4, left: 0.5, ms: 3_500 })
    expect(windowClock(phase, 9_000, 7_000)).toEqual({ seconds: 0, left: 0, ms: 0 })
    // A fresh window after a cancel can run past the original length; the bar stays full.
    expect(windowClock(phase, 0, 5_000)).toEqual({ seconds: 7, left: 1, ms: 7_000 })
    expect(windowClock(game().phase, 0, 7_000)).toBeNull()
  })

  test('only a seated player still in, holding a cancel card, during a window, can answer', () => {
    const g = windowOf()
    expect(cancelCards(g)).toEqual([cardOf(g, 'decoy-trap')])
    expect(cancelCards(game())).toEqual([])
    const out = windowOf()
    out.seats[0].out = true
    expect(cancelCards(out)).toEqual([])
    const none = windowOf()
    none.hand = none.hand!.filter((c) => c.kind !== 'decoy-trap')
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
    expect(logLines(g, NAMES).map((l) => textOf(l.parts))).toEqual([
      `Cat played ${C} to cancel your ${C}.`,
      `You played ${C} to cancel Owl’s ${name('burn')}.`,
      `Owl played ${name('burn')} at you.`,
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

describe('the new legendaries', () => {
  const CA = name('counterattack')
  const DW = name('dual-wield')
  const C = name('decoy-trap')
  const burgle = { seat: 'owl', card: { id: 'c90', kind: 'burgle' }, target: 'fox' }
  const answer = (seat: string, id: string, kind: string) => ({ seat, card: { id, kind } })
  const withCards = (kinds: string[]) => kinds.map((kind, i) => ({ id: `h${i}`, kind }))
  const windowOf = (
    alibis: { seat: string; card: { id: string; kind: string } }[] = [],
    you = 'fox',
    played: { seat: string; card: { id: string; kind: string }; target?: string } = burgle,
  ) =>
    game(
      {
        hand: withCards(['counterattack', 'decoy-trap', 'burn']),
        phase: { kind: 'window', played, alibis, deadline: 7_000 },
      },
      you,
    )

  test('only the seat the card hits may play a Counterattack', () => {
    expect(counterCards(windowOf()).map((c) => c.kind)).toEqual(['counterattack'])
    expect(counterCards(windowOf([], 'cat'))).toEqual([])
    expect(counterCards(windowOf([answer('cat', 'c91', 'decoy-trap')]))).toEqual([])
    expect(counterCards(windowOf([answer('fox', 'c91', 'counterattack')]))).toEqual([])
    expect(counterCards(windowOf([answer('fox', 'c91', 'counterattack')], 'owl'))).toHaveLength(1)
    const tax = { seat: 'owl', card: { id: 'c90', kind: 'city-tax' } }
    expect(counterCards(windowOf([], 'cat', tax))).toHaveLength(1)
    expect(counterCards(windowOf([], 'owl', tax))).toEqual([])
    expect(counterCards(game())).toEqual([])
  })

  test('the cards that glow are the ones that could answer the window now', () => {
    // Fox holds h0 Counterattack, h1 Decoy Trap and h2 Burn.
    expect(answerCardIds(windowOf())).toEqual(['h0', 'h1'])
    expect(answerCardIds(windowOf([], 'cat'))).toEqual(['h1'])
    expect(answerCardIds(windowOf([answer('cat', 'c91', 'decoy-trap')]))).toEqual(['h1'])
    expect(answerCardIds(windowOf([answer('fox', 'c91', 'counterattack')], 'owl'))).toEqual([
      'h0',
      'h1',
    ])
    const out = windowOf()
    out.seats[0].out = true
    expect(answerCardIds(out)).toEqual([])
    const watching = windowOf()
    watching.you = null
    watching.hand = null
    expect(answerCardIds(watching)).toEqual([])
    expect(answerCardIds(game({ hand: withCards(['counterattack', 'decoy-trap']) }))).toEqual([])
  })

  test('the window says when a card is turned, and what a Decoy Trap on it does', () => {
    const turned = windowSummary(windowOf([answer('fox', 'c91', 'counterattack')]), NAMES)!
    expect(turned).toMatchObject({
      state: 'turned',
      stands: true,
      stack: `Your ${CA} turned ${name('burgle')} back on Owl.`,
      answer: `Anyone holding ${anOf(C)} can cancel the ${CA}.`,
      count: `1 ${CA}`,
      aim: `your ${CA}`,
      turn: `turns your ${name('burgle')} back on you`,
    })
    const undone = windowSummary(
      windowOf([answer('fox', 'c91', 'counterattack'), answer('owl', 'c92', 'decoy-trap')]),
      NAMES,
    )!
    expect(undone).toMatchObject({
      state: 'stands',
      stack: `Owl’s ${C} cancelled the ${CA}, so ${name('burgle')} stands again.`,
      count: `1 ${C} · 1 ${CA}`,
    })
    const back = windowSummary(
      windowOf([
        answer('fox', 'c91', 'counterattack'),
        answer('owl', 'c92', 'decoy-trap'),
        answer('cat', 'c93', 'decoy-trap'),
      ]),
      NAMES,
    )!
    expect(back).toMatchObject({
      state: 'turned',
      stack: `Cat’s ${C} cancelled the cancel, so ${name('burgle')} hits Owl.`,
    })
  })

  test('a Dual Wield asks for its partner, then the partner’s target', () => {
    const g = game({ hand: withCards(['dual-wield', 'burgle', 'burgle', 'scavenge']) })
    expect(startPlay(g, 'h0')).toEqual({ kind: 'pair', cardId: 'h0', cardKind: 'dual-wield' })
    expect(startPlay(g, 'h1', 'h0')).toEqual({
      kind: 'pick',
      cardId: 'h1',
      cardKind: 'burgle',
      targets: ['owl', 'cat', 'elk'],
      with: 'h0',
    })
    expect(startPlay(g, 'h3', 'h0')).toEqual({
      kind: 'send',
      action: { type: 'play', cardId: 'h3', with: 'h0' },
    })
    const two = { ...g, seats: g.seats.slice(0, 2) }
    expect(startPlay(two, 'h0')).toEqual({ kind: 'pair', cardId: 'h0', cardKind: 'dual-wield' })
    expect(startPlay(two, 'h1', 'h0')).toEqual({
      kind: 'send',
      action: { type: 'play', cardId: 'h1', target: 'owl', with: 'h0' },
    })
    expect(startPlay(g, 'h0', 'h0')).toBeNull()
    expect(startPlay(g, 'h1', 'nope')).toBeNull()
    const alone = game({ hand: withCards(['dual-wield']) })
    expect(startPlay(alone, 'h0')).toEqual({
      kind: 'send',
      action: { type: 'play', cardId: 'h0' },
    })
    const unpaired = game({ hand: withCards(['dual-wield', 'decoy-trap', 'counterattack']) })
    expect(startPlay(unpaired, 'h0')).toEqual({
      kind: 'send',
      action: { type: 'play', cardId: 'h0' },
    })
    expect(startPlay(unpaired, 'h1', 'h0')).toBeNull()
    expect(startPlay(unpaired, 'h2', 'h0')).toBeNull()
    expect(partnerErrorText('counterattack')).toBe(`${DW} can’t be played with a ${CA}.`)
    expect(playErrorText(new ApiError(409, 'bad-partner'))).toBe(
      `${DW} can’t be played with that card.`,
    )
  })

  test('log lines for each new card', () => {
    const at = 1
    const card = (kind: string) => ({ id: 'c99', kind })
    const lines = (log: LogEntry[], seats?: PlayerView['seats']) => {
      const g = game({ log, ...(seats ? { seats } : {}) })
      return log.map((entry, i) => logText(g, NAMES, entry, i))
    }
    expect(
      lines([
        {
          at,
          type: 'play',
          seat: 'owl',
          card: card('burgle'),
          target: 'fox',
          with: card('dual-wield'),
        },
        { at, type: 'counter', seat: 'fox', card: card('counterattack') },
        { at, type: 'alibi', seat: 'cat', card: card('decoy-trap') },
        { at, type: 'turned', seat: 'fox', target: 'owl', card: card('burgle') },
      ]),
    ).toEqual([
      `Owl played ${name('burgle')} with ${DW} at you.`,
      `You played ${CA} against Owl’s ${name('burgle')}.`,
      `Cat played ${C} to cancel your ${CA}.`,
      `${name('burgle')} was turned back on Owl, as if you played it.`,
    ])
    const seats = game().seats.map((s) => (s.id === 'cat' ? { ...s, turnPlays: 2 } : s))
    expect(
      lines(
        [
          { at, type: 'marked', seat: 'owl', mark: 'skip' },
          { at, type: 'skipped', seat: 'owl' },
          { at, type: 'marked', seat: 'fox', mark: 'extra-turn' },
          { at, type: 'turn', seat: 'fox', drew: true, extra: true },
          { at, type: 'turn', seat: 'owl', drew: true },
          { at, type: 'marked', seat: 'cat', mark: 'no-retreat' },
        ],
        seats,
      ),
    ).toEqual([
      'Owl’s next turn will be skipped.',
      'Owl’s turn was skipped.',
      'You will take an extra turn next time round.',
      'You take an extra turn.',
      null,
      'Cat can’t draw for the rest of the game, but may play 2 cards a turn.',
    ])
  })

  test('a Counterattack sent back names the player whose card it has become', () => {
    const burgle = { id: 'c1', kind: 'burgle' }
    const log: LogEntry[] = [
      { at: 1, type: 'play', seat: 'owl', card: burgle, target: 'fox' },
      { at: 2, type: 'counter', seat: 'fox', card: { id: 'c2', kind: 'counterattack' } },
      { at: 3, type: 'counter', seat: 'owl', card: { id: 'c3', kind: 'counterattack' } },
      { at: 4, type: 'alibi', seat: 'cat', card: { id: 'c4', kind: 'decoy-trap' } },
      { at: 5, type: 'counter', seat: 'owl', card: { id: 'c5', kind: 'counterattack' } },
      { at: 6, type: 'turned', seat: 'owl', target: 'fox', card: burgle },
    ]
    const g = game({ log })
    expect(log.map((entry, i) => logText(g, NAMES, entry, i))).toEqual([
      `Owl played ${name('burgle')} at you.`,
      `You played ${CA} against Owl’s ${name('burgle')}.`,
      `Owl played ${CA} against your ${name('burgle')}.`,
      `Cat played ${C} to cancel Owl’s ${CA}.`,
      `Owl played ${CA} against your ${name('burgle')}.`,
      `${name('burgle')} was turned back on you, as if Owl played it.`,
    ])
  })

  test('a turned City Tax reads as the giver giving', () => {
    const log: LogEntry[] = [
      { at: 1, type: 'play', seat: 'owl', card: { id: 'c1', kind: 'city-tax' } },
      { at: 2, type: 'counter', seat: 'fox', card: { id: 'c2', kind: 'counterattack' } },
      { at: 3, type: 'turned', seat: 'fox', target: 'owl', card: { id: 'c1', kind: 'city-tax' } },
      { at: 4, type: 'took', seat: 'fox', from: 'owl', count: 1 },
    ]
    expect(logText(game({ log }), NAMES, log[3], 3)).toBe('Owl gave you a card.')
  })

  test('a choice after a Counterattack names the hand it really takes from', () => {
    const played = { seat: 'owl', card: { id: 'c90', kind: 'pickpocket' }, target: 'fox' }
    const g = game({
      phase: {
        kind: 'choice',
        played,
        strike: { seat: 'fox', target: 'owl' },
        choices: [{ seat: 'fox', kind: 'cards', count: 1, own: false, answered: false }],
        mine: { kind: 'cards', count: 1, from: 'owl', cards: [] },
        deadline: 1,
      },
    })
    expect(choiceSummary(g, NAMES)!.ask).toBe('Pick 1 card to take from Owl’s hand.')
  })

  test('Counterattack errors say what went wrong', () => {
    expect(counterErrorText(new ApiError(409, 'not-targeted'))).toBe(
      `The card no longer hits you, so your ${CA} can’t turn it.`,
    )
    expect(counterErrorText(new ApiError(503, 'busy'))).toBe(
      `The table is busy. Try your ${CA} again.`,
    )
    expect(playErrorText(new ApiError(409, 'not-a-double-card'))).toBe(
      `Only a ${DW} can be played with another card.`,
    )
  })
})

describe('the deprecated cards', () => {
  const combo = { id: 'c50', kind: 'full-combo' }

  test('Full Combo asks for a player to take from, then one to discard from', () => {
    const g = game({ hand: [combo] })
    expect(startPlay(g, combo.id)).toEqual({
      kind: 'pick',
      cardId: combo.id,
      cardKind: combo.kind,
      targets: ['owl', 'cat', 'elk'],
    })
    expect(startPlay(g, combo.id, undefined, 'cat')).toMatchObject({ kind: 'pick', first: 'cat' })
    // A first player no longer there starts the play over.
    expect(startPlay(g, combo.id, undefined, 'fox')).not.toHaveProperty('first')
    expect(aimText(combo.kind)).toBe('pick a player to take a card from')
    expect(aimText(combo.kind, 'cat')).toBe(
      'pick a player to discard a card from, the same one or another',
    )
    expect(aimText('burgle')).toBe('pick a player')
  })

  test('a play at two players names both, or one when it is the same player', () => {
    const play = (secondTarget: string): LogEntry => ({
      at: 1,
      type: 'play',
      seat: 'owl',
      card: combo,
      target: 'cat',
      secondTarget,
    })
    expect(logText(game(), NAMES, play('fox'))).toBe(
      `Owl played ${name(combo.kind)} at Cat and you.`,
    )
    expect(logText(game(), NAMES, play('cat'))).toBe(`Owl played ${name(combo.kind)} at Cat.`)
  })

  test('a Recycle pick asks for a card to discard', () => {
    const played = { seat: 'owl', card: { id: 'c90', kind: 'recycle' } }
    const choices: ChoiceView[] = ['owl', 'fox'].map((seat) => ({
      seat,
      kind: 'cards',
      count: 1,
      own: true,
      answered: false,
    }))
    const g = game({ hand: [combo] })
    const mine: MyChoiceView = { kind: 'cards', count: 1, from: 'fox', cards: [combo] }
    const phase: PhaseView = {
      kind: 'choice',
      played,
      strike: strikeOf(played),
      choices,
      deadline: 10,
      mine,
    }
    expect(choiceSummary({ ...g, phase }, NAMES)).toMatchObject({
      played: 'Owl played Recycle.',
      ask: 'Pick 1 card to discard.',
      waiting: 'Waiting for Owl and you to each pick 1 card to discard…',
    })
  })
})
