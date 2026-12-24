import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFailed,
} from 'vitest'
import { cardDef, LOG_MAX } from '../../src/game/index.js'
import type { GameState, PlayerView } from '../../src/game/index.js'
import type { RoomView } from '../../src/live/protocol.js'
import { clock } from '../cycle.js'
import { call, createTestDatabase, DATABASE_URL, joinAs } from './harness.js'
import type { Reply, TestDatabase } from './harness.js'

interface Player {
  token: string
  id: string
}

describe.skipIf(!DATABASE_URL)('game actions and timers against Postgres', () => {
  let db: TestDatabase
  let t = 0
  const realNow = clock.now

  beforeAll(async () => {
    db = await createTestDatabase()
  }, 30_000)
  afterAll(async () => {
    await db?.drop()
  })
  beforeEach(async () => {
    await db.reset()
    t = 1_900_000_000_000
    clock.now = () => t
  })
  afterEach(() => {
    clock.now = realNow
  })

  const version = async () => Number((await db.sql`select version from rooms`)[0].version)
  const statusOf = async (id: string) =>
    (await db.sql`select status from people where id = ${id}`)[0]?.status as string | undefined
  const gameOf = async (player: Player): Promise<PlayerView> => {
    const reply = await call(db.sql, 'view', player.token)
    expect(reply.status).toBe(200)
    return reply.body.game
  }
  const act = (player: Player, action: object) => call(db.sql, 'action', player.token, { action })
  const expectOk = (reply: Reply) => {
    expect(reply.status, JSON.stringify(reply.body)).toBe(200)
    return reply
  }
  // Asked by someone else, since any request marks its caller as seen.
  const awayOf = async (asker: Player, id: string) => {
    const view = expectOk(await call(db.sql, 'view', asker.token)).body as RoomView
    return view.room.people.find((p) => p.id === id)!.away
  }
  const seenLately = async (id: string) =>
    (
      await db.sql`
        select last_seen > statement_timestamp() - interval '5 seconds' as fresh
        from people where id = ${id}`
    )[0].fresh as boolean
  const markSeen = (id: string, ago: string) =>
    db.sql`update people set last_seen = statement_timestamp() - ${ago}::interval where id = ${id}`

  async function startWith(...names: string[]): Promise<Player[]> {
    const players = []
    for (const name of names) players.push(await joinAs(db.sql, name))
    expectOk(await call(db.sql, 'start', players[0].token))
    return players
  }

  function playFor(view: PlayerView, avoidAlibi = true): object {
    const hand = view.hand!
    const card = (avoidAlibi && hand.find((c) => c.kind !== 'decoy-trap')) || hand[0]
    if (cardDef(card.kind).targeting !== 'player') return { type: 'play', cardId: card.id }
    const target = view.seats.find((s) => s.id !== view.you && !s.out && !s.shielded)
    return target
      ? { type: 'play', cardId: card.id, target: target.id }
      : { type: 'play', cardId: card.id }
  }

  const byId = (players: Player[], id: string) => players.find((p) => p.id === id)!

  it('plays a 3-player game through the API to the end and settles the room in that save', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const [{ game: initial }] = await db.sql`select game from rooms`
    // The deal and every bot pick come from the game's rng, so this state replays the run.
    onTestFailed(() => console.error(`Initial game state: ${JSON.stringify(initial)}`))
    const joiner = await joinAs(db.sql, 'late')
    expect(await statusOf(joiner.id)).toBe('waiting')

    let actions = 0
    let alibis = 0
    let ended = false
    for (let step = 0; step < 1000 && !ended; step++) {
      const views = await Promise.all(players.map(gameOf))
      const phase = views[0].phase
      let reply: Reply
      if (phase.kind === 'play') {
        const turn = views.find((v) => v.you === views[0].turn.seat)!
        reply = expectOk(await act(byId(players, turn.you!), playFor(turn)))
        actions++
      } else if (phase.kind === 'window') {
        const holder = views.find(
          (v) =>
            alibis === 0 &&
            !v.seats.find((s) => s.id === v.you)!.out &&
            v.hand!.some((c) => c.kind === 'decoy-trap'),
        )
        if (holder) {
          const cardId = holder.hand!.find((c) => c.kind === 'decoy-trap')!.id
          reply = expectOk(await act(byId(players, holder.you!), { type: 'alibi', cardId }))
          alibis++
        } else {
          t = phase.deadline + 250
          reply = expectOk(await call(db.sql, 'tick', players[step % 3].token))
        }
      } else if (phase.kind === 'choice') {
        const chooser = views.find((v) => v.phase.kind === 'choice' && v.phase.mine)
        const mine = chooser?.phase.kind === 'choice' ? chooser.phase.mine : undefined
        if (chooser && mine?.kind === 'rarity') {
          reply = expectOk(
            await act(byId(players, chooser.you!), { type: 'pickRarity', rarity: 'common' }),
          )
          actions++
        } else if (chooser && mine?.kind === 'cards') {
          const cardIds = mine.cards.slice(0, mine.count).map((c) => c.id)
          reply = expectOk(await act(byId(players, chooser.you!), { type: 'choose', cardIds }))
          actions++
        } else {
          t = phase.deadline + 250
          reply = expectOk(await call(db.sql, 'tick', players[0].token))
        }
      } else {
        throw new Error('The game ended without a save noticing')
      }

      const [room] = await db.sql`select version, game->'phase'->>'kind' as kind from rooms`
      expect(reply.body.version).toBe(Number(room.version))
      if (room.kind === 'over') {
        ended = true
        expect(await statusOf(joiner.id)).toBe('seated')
      } else {
        expect(await statusOf(joiner.id)).toBe('waiting')
      }
    }
    expect(ended).toBe(true)
    expect(actions).toBeGreaterThan(3)

    const final = await gameOf(players[1])
    expect(final.phase.kind).toBe('over')
    for (const p of players) expect(await statusOf(p.id)).toBe('seated')
    expect(await act(players[0], { type: 'alibi', cardId: 'x' })).toEqual({
      status: 409,
      body: { error: 'game-over' },
    })
    expect(await act(joiner, { type: 'alibi', cardId: 'x' })).toEqual({
      status: 403,
      body: { error: 'not-playing' },
    })
  }, 60_000)

  it('applies exactly one of two actions racing for the same turn', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const view = await gameOf(players[0])
    const turn = byId(players, view.turn.seat)
    const hand = (await gameOf(turn)).hand!
    const cards = hand.filter((c) => cardDef(c.kind).targeting !== 'player').slice(0, 2)
    const first = cards[0] ?? hand[0]
    const second = cards[1] ?? hand.find((c) => c !== first)!
    const target = players.find((p) => p !== turn)!.id
    const playOf = (card: { id: string; kind: string }) =>
      cardDef(card.kind).targeting === 'player'
        ? { type: 'play', cardId: card.id, target }
        : { type: 'play', cardId: card.id }

    const before = await version()
    const replies = await Promise.all([act(turn, playOf(first)), act(turn, playOf(second))])
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409])
    expect(replies.find((r) => r.status === 409)!.body).toEqual({ error: 'wrong-phase' })
    expect(replies.find((r) => r.status === 200)!.body).toEqual({ version: before + 1 })
    expect(await version()).toBe(before + 1)
    const after = await gameOf(turn)
    expect(after.hand).toHaveLength(hand.length - 1)
    expect(after.phase.kind).toBe('window')
  })

  it('refuses bad bodies, people without a seat, and engine errors without saving', async () => {
    const lone = await joinAs(db.sql, 'lone')
    expect(await act(lone, { type: 'play', cardId: 'x' })).toEqual({
      status: 403,
      body: { error: 'not-playing' },
    })
    expect(await call(db.sql, 'action', lone.token, {})).toEqual({
      status: 400,
      body: { error: 'bad-request' },
    })
    expect(await act(lone, { type: 'setAway', seat: lone.id, away: true })).toEqual({
      status: 400,
      body: { error: 'bad-request' },
    })
    expect(await call(db.sql, 'action', null, { action: { type: 'alibi', cardId: 'x' } })).toEqual({
      status: 401,
      body: { error: 'unknown-token' },
    })

    await call(db.sql, 'leave', lone.token)
    const players = await startWith('ace', 'bea', 'cy')
    const view = await gameOf(players[0])
    const idle = players.find((p) => p.id !== view.turn.seat)!
    const before = await version()
    expect(await act(idle, playFor(await gameOf(idle)))).toEqual({
      status: 409,
      body: { error: 'not-your-turn' },
    })
    expect(await act(idle, { type: 'choose', cardIds: [] })).toEqual({
      status: 409,
      body: { error: 'wrong-phase' },
    })
    expect(await version()).toBe(before)
  })

  it('arranges a hand through the action endpoint, off turn, and broadcasts the new version', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const view = await gameOf(players[0])
    const idle = players.find((p) => p.id !== view.turn.seat)!
    const before = await gameOf(idle)
    const order = before.hand!.map((c) => c.id).reverse()
    const version0 = await version()

    expect(expectOk(await act(idle, { type: 'arrange', order })).body).toEqual({
      version: version0 + 1,
    })
    const after = await gameOf(idle)
    expect(after.hand!.map((c) => c.id)).toEqual(order)
    expect(after.phase).toEqual(before.phase)
    expect(after.log).toEqual(before.log)

    expect(expectOk(await act(idle, { type: 'arrange', order })).body).toEqual({
      version: version0 + 1,
    })
    expect(await act(idle, { type: 'arrange', order: [order[0], order[0]] })).toEqual({
      status: 409,
      body: { error: 'bad-order' },
    })
    expect(await act(idle, { type: 'arrange', order: 'x' })).toEqual({
      status: 400,
      body: { error: 'bad-request' },
    })
    expect(await version()).toBe(version0 + 1)
  })

  it('changes nothing on a tick before the deadline and saves once when ticks race after it', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const view = await gameOf(players[0])
    if (view.phase.kind !== 'play') throw new Error('Expected a play phase')
    const before = await version()

    t = view.phase.deadline - 1
    expect(await call(db.sql, 'tick', players[1].token)).toEqual({
      status: 200,
      body: { version: before },
    })
    expect(await call(db.sql, 'tick')).toEqual({ status: 200, body: { version: before } })
    expect(await version()).toBe(before)

    // The timed-out player's own tick would also mark their seat back, a second save.
    const turn = byId(players, view.turn.seat)
    const others = players.filter((p) => p !== turn)
    t = view.phase.deadline + 250
    const replies = await Promise.all([
      ...others.map((p) => call(db.sql, 'tick', p.token)),
      ...others.map((p) => call(db.sql, 'tick', p.token)),
      call(db.sql, 'tick'),
    ])
    for (const reply of replies)
      expect(reply).toEqual({ status: 200, body: { version: before + 1 } })
    expect(await version()).toBe(before + 1)

    const after = await gameOf(others[0])
    expect(after.phase.kind).toBe('window')
    expect(after.log.at(-1)).toMatchObject({ type: 'play', seat: view.turn.seat, auto: true })
    expect(await call(db.sql, 'tick', turn.token)).toEqual({
      status: 200,
      body: { version: before + 2 },
    })
    expect(await call(db.sql, 'tick', 'x'.repeat(43))).toMatchObject({ status: 401 })
  })

  it('keeps a stale player their full turn, plays for them at its deadline and then marks the seat away', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const first = await gameOf(players[0])
    if (first.phase.kind !== 'play') throw new Error('Expected a play phase')
    const sleeper = byId(players, first.turn.seat)
    const awake = players.find((p) => p !== sleeper)!
    await markSeen(sleeper.id, '30 seconds')

    const before = await version()
    const seen = expectOk(await call(db.sql, 'view', awake.token)).body as RoomView
    expect(await version()).toBe(before)
    expect(seen.room.people.find((p) => p.id === sleeper.id)!.away).toBe(true)
    expect(seen.game!.seats.find((s) => s.id === sleeper.id)!.away).toBe(false)
    expect(seen.game!.phase).toEqual(first.phase)

    t = first.phase.deadline - 1
    expect((await call(db.sql, 'tick', awake.token)).body).toEqual({ version: before })
    t += 1
    expect((await call(db.sql, 'tick', awake.token)).body).toEqual({ version: before + 1 })
    const played = await gameOf(awake)
    expect(played.phase).toMatchObject({ kind: 'window', played: { seat: sleeper.id } })
    expect(played.log.at(-1)).toMatchObject({ type: 'play', seat: sleeper.id, auto: true })
    expect(played.seats.find((s) => s.id === sleeper.id)!.away).toBe(true)
    expect((await call(db.sql, 'tick', awake.token)).body).toEqual({ version: before + 1 })
    expect(await awayOf(awake, sleeper.id)).toBe(true)

    await markSeen(sleeper.id, '30 seconds')
    for (const name of ['heartbeat', 'view', 'tick'] as const) {
      expectOk(await call(db.sql, name, sleeper.token, {}, true))
    }
    expect(await version()).toBe(before + 1)
    expect(await seenLately(sleeper.id)).toBe(true)
    expect((await gameOf(awake)).seats.find((s) => s.id === sleeper.id)!.away).toBe(true)

    expect((await call(db.sql, 'heartbeat', sleeper.token)).body).toEqual({ version: before + 2 })
    expect(await awayOf(awake, sleeper.id)).toBe(false)
    expect((await gameOf(awake)).seats.find((s) => s.id === sleeper.id)!.away).toBe(false)
  })

  it('takes an action sent from a hidden tab as the player being back', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const first = await gameOf(players[0])
    if (first.phase.kind !== 'play') throw new Error('Expected a play phase')
    const sleeper = byId(players, first.turn.seat)
    const awake = players.find((p) => p !== sleeper)!
    t = first.phase.deadline
    expectOk(await call(db.sql, 'tick', awake.token))
    expect((await gameOf(awake)).seats.find((s) => s.id === sleeper.id)!.away).toBe(true)

    const refused = await call(
      db.sql,
      'action',
      sleeper.token,
      { action: { type: 'choose', cardIds: [] } },
      true,
    )
    expect(refused).toEqual({ status: 409, body: { error: 'wrong-phase' } })
    expect((await gameOf(awake)).seats.find((s) => s.id === sleeper.id)!.away).toBe(false)
  })

  it('keeps a hidden tab its seat for the next game when the game ends meanwhile', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const hidden = players[2]
    await markSeen(hidden.id, '3 minutes')
    expectOk(await call(db.sql, 'heartbeat', hidden.token, {}, true))
    expect(await seenLately(hidden.id)).toBe(true)

    t += 24 * 60 * 60 * 1000
    expectOk(await call(db.sql, 'tick', players[0].token))
    const [room] = await db.sql`select game->'phase'->>'kind' as kind from rooms`
    expect(room.kind).toBe('over')
    expect(await statusOf(hidden.id)).toBe('seated')

    const back = expectOk(await call(db.sql, 'view', hidden.token)).body as RoomView
    expect(back.you).toMatchObject({ id: hidden.id, status: 'seated' })
    expectOk(await call(db.sql, 'start', players[0].token))
    expect((await gameOf(hidden)).seats.map((s) => s.id)).toContain(hidden.id)
  })

  it("takes a stale player's own action as theirs, and any request clears the away mark", async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const first = await gameOf(players[0])
    const turn = byId(players, first.turn.seat)
    const watcher = players.find((p) => p !== turn)!
    const play = playFor(await gameOf(turn))
    await markSeen(turn.id, '30 seconds')
    expect(await awayOf(watcher, turn.id)).toBe(true)

    const before = await version()
    expect(await act(turn, play)).toEqual({ status: 200, body: { version: before + 1 } })
    const after = await gameOf(watcher)
    expect(after.phase).toMatchObject({ kind: 'window', played: { seat: turn.id } })
    expect(after.log.at(-1)).not.toHaveProperty('auto')
    expect(await awayOf(watcher, turn.id)).toBe(false)

    await markSeen(watcher.id, '30 seconds')
    expect(await awayOf(turn, watcher.id)).toBe(true)
    expect(await act(watcher, { type: 'choose', cardIds: [] })).toEqual({
      status: 409,
      body: { error: 'wrong-phase' },
    })
    expect(await version()).toBe(before + 1)
    expect(await awayOf(turn, watcher.id)).toBe(false)
  })

  it('lets a player leave mid-game; their seat plays as a bot and the game goes on', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const first = await gameOf(players[0])
    const leaver = byId(players, first.turn.seat)
    const stayers = players.filter((p) => p !== leaver)

    expectOk(await call(db.sql, 'leave', leaver.token))
    expect(await statusOf(leaver.id)).toBe('left')
    const view = await gameOf(stayers[0])
    expect(view.seats.find((s) => s.id === leaver.id)!.away).toBe(true)
    expect(view.phase).toEqual({ kind: 'play', deadline: t + view.config.botDelayMs })

    t += view.config.botDelayMs
    expectOk(await call(db.sql, 'tick', stayers[0].token))
    const played = await gameOf(stayers[1])
    if (played.phase.kind !== 'window') throw new Error('Expected a window')
    expect(played.phase.played.seat).toBe(leaver.id)

    t = played.phase.deadline
    let now = played as PlayerView
    // A card with an extra play leaves the bot an optional play of its own; it ends at its deadline.
    const leaverDone = (v: PlayerView) => v.phase.kind === 'play' && v.turn.seat !== leaver.id
    for (let i = 0; i < 8 && !leaverDone(now); i++) {
      const mine = now.phase.kind === 'choice' ? now.phase.mine : undefined
      if (mine?.kind === 'rarity') {
        expectOk(await act(byId(players, now.you!), { type: 'pickRarity', rarity: 'rare' }))
      } else if (mine?.kind === 'cards') {
        expectOk(
          await act(byId(players, now.you!), {
            type: 'choose',
            cardIds: mine.cards.slice(0, mine.count).map((c) => c.id),
          }),
        )
      } else if (now.phase.kind !== 'over') {
        t = Math.max(t, now.phase.deadline)
        expectOk(await call(db.sql, 'tick', stayers[0].token))
      }
      now = await gameOf(stayers[i % 2])
    }
    expect(now.phase.kind).toBe('play')
    expect(now.turn.seat).not.toBe(leaver.id)
    expect(await statusOf(leaver.id)).toBe('left')
    expectOk(
      await act(byId(players, now.turn.seat), playFor(await gameOf(byId(players, now.turn.seat)))),
    )
  })

  it('settles the room in the save where a tick ends the game', async () => {
    const players = await startWith('ace', 'bea', 'cy', 'leaver', 'sleeper')
    const late = []
    for (let i = 0; i < 6; i++) late.push(await joinAs(db.sql, `late${i}`))
    expect(await Promise.all(late.map((p) => statusOf(p.id)))).toEqual([
      'waiting',
      'watching',
      'watching',
      'watching',
      'watching',
      'watching',
    ])
    expectOk(await call(db.sql, 'leave', players[3].token))
    await markSeen(players[4].id, '3 minutes')
    await markSeen(players[1].id, '30 seconds')

    t += 24 * 60 * 60 * 1000
    const before = await version()
    const reply = expectOk(await call(db.sql, 'tick', players[0].token))
    expect(reply.body.version).toBe(before + 1)
    expect(await version()).toBe(before + 1)

    const [room] = await db.sql`select game->'phase'->>'kind' as kind from rooms`
    expect(room.kind).toBe('over')
    expect(await statusOf(players[3].id)).toBeUndefined()
    expect(await statusOf(players[4].id)).toBeUndefined()
    const statuses = await Promise.all([...players.slice(0, 3), ...late].map((p) => statusOf(p.id)))
    expect(statuses).toEqual([...Array(6).fill('seated'), 'watching', 'watching', 'watching'])
    const order = await db.sql`
      select id from people where status = 'seated' order by seat_order`
    expect(order.map((r) => r.id)).toEqual(
      [...players.slice(0, 3), ...late.slice(0, 3)].map((p) => p.id),
    )

    const view = await call(db.sql, 'view', late[0].token)
    expect(view.body.version).toBe(before + 1)
    expect(Object.keys(view.body.room.seatNames)).toHaveLength(5)
    expect(view.body.game.phase.kind).toBe('over')
  })

  async function finishGame(players: Player[]) {
    t += 24 * 60 * 60 * 1000
    expectOk(await call(db.sql, 'tick', players[0].token))
    const [room] = await db.sql`select game->'phase'->>'kind' as kind from rooms`
    expect(room.kind).toBe('over')
  }
  const storedRoom = async () =>
    (await db.sql`select game, seat_names, game_number, version::int as version from rooms`)[0]

  it('clears the finished game in the save where its last player leaves', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    await finishGame(players)
    for (const p of players.slice(0, 2)) expectOk(await call(db.sql, 'leave', p.token))
    expect((await storedRoom()).game).not.toBeNull()

    const before = await version()
    const reply = expectOk(await call(db.sql, 'leave', players[2].token))
    expect(reply.body.version).toBe(before + 1)
    expect(await storedRoom()).toMatchObject({
      game: null,
      seat_names: null,
      game_number: 1,
      version: before + 1,
    })
    expect(await db.sql`select id from people`).toHaveLength(0)
  })

  it('keeps a finished game while a player stays, and clears it once presence deletes them', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const watcher = await joinAs(db.sql, 'late')
    await finishGame(players)
    expectOk(await call(db.sql, 'leave', players[0].token))
    expectOk(await call(db.sql, 'leave', players[1].token))
    const kept = expectOk(await call(db.sql, 'view', watcher.token)).body as RoomView
    expect(kept.game!.phase.kind).toBe('over')
    expect(kept.room.seatNames).not.toBeNull()

    await markSeen(players[2].id, '3 minutes')
    const before = await version()
    const cleared = expectOk(await call(db.sql, 'view', watcher.token)).body as RoomView
    expect(cleared.version).toBe(before + 1)
    expect(cleared.game).toBeNull()
    expect(cleared.room).toMatchObject({ seatNames: null, gameNumber: 1 })
    expect(await storedRoom()).toMatchObject({ game: null, seat_names: null })
    expect(await statusOf(watcher.id)).toBe('seated')
  })

  it('keeps nobody and no game once everyone has closed the tab, from the next visit on', async () => {
    const empty = async () => {
      expect(await storedRoom()).toMatchObject({ game: null, seat_names: null })
      expect(await db.sql`select id from people`).toHaveLength(0)
    }
    const everyoneGone = () =>
      db.sql`update people set last_seen = statement_timestamp() - interval '1 hour'`

    await joinAs(db.sql, 'ace')
    await joinAs(db.sql, 'bea')
    await everyoneGone()
    expectOk(await call(db.sql, 'view'))
    await empty()

    await startWith('ace', 'bea', 'cy')
    await joinAs(db.sql, 'late')
    await everyoneGone()
    t += 60 * 60 * 1000
    expectOk(await call(db.sql, 'view'))
    await empty()

    await finishGame(await startWith('ace', 'bea', 'cy'))
    expect((await storedRoom()).game).not.toBeNull()
    await everyoneGone()
    expectOk(await call(db.sql, 'view'))
    await empty()
  })

  it('stores only the end of a long log, and tells browsers how much is missing', async () => {
    const players = await startWith('ace', 'bea', 'cy', 'dee', 'eve', 'fay')
    await finishGame(players)
    const { game } = (await storedRoom()) as { game: GameState }
    expect(game.logStart).toBeGreaterThan(0)
    expect(game.log.length).toBeLessThanOrEqual(LOG_MAX)
    expect(game.log[0].type).toBe('turn')
    expect(game.log.at(-1)!.type).toBe('over')

    const view = await gameOf(players[0])
    expect(view.logStart).toBe(game.logStart)
    expect(view.log).toHaveLength(game.log.length)
  })

  it('turns a card back with a counter sent through the action endpoint', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const [{ game }] = await db.sql`select game from rooms`
    const state = game as { turn: { seat: number }; seats: { id: string; hand: object[] }[] }
    const mover = state.seats[state.turn.seat]
    const target = state.seats[(state.turn.seat + 1) % 3]
    mover.hand = [
      { id: 'x1', kind: 'burgle' },
      { id: 'x2', kind: 'giant-shield' },
      { id: 'x3', kind: 'giant-shield' },
    ]
    target.hand = [
      { id: 'x4', kind: 'counterattack' },
      { id: 'x5', kind: 'giant-shield' },
    ]
    await db.sql`update rooms set game = ${db.sql.json(game as object)}`
    expectOk(await act(byId(players, mover.id), { type: 'play', cardId: 'x1', target: target.id }))
    expect(await act(byId(players, mover.id), { type: 'counter', cardId: 'x2' })).toEqual({
      status: 409,
      body: { error: 'not-a-counter-card' },
    })
    expectOk(await act(byId(players, target.id), { type: 'counter', cardId: 'x4' }))
    const window = await gameOf(players[0])
    if (window.phase.kind !== 'window')
      throw new Error(`Expected a window, got ${window.phase.kind}`)
    expect(window.phase.alibis).toEqual([
      { seat: target.id, card: { id: 'x4', kind: 'counterattack' } },
    ])
    t = window.phase.deadline + 250
    expectOk(await call(db.sql, 'tick', players[0].token))
    const after = await gameOf(byId(players, target.id))
    expect(after.seats.find((s) => s.id === mover.id)!.cardCount).toBe(0)
    // The target's own turn has started, with its draw.
    expect(after.hand!.map((c) => c.id)).toEqual(expect.arrayContaining(['x2', 'x3', 'x5']))
    expect(after.log.some((e) => e.type === 'turned')).toBe(true)
  })

  it('clears a game saved under the previous rules', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    await db.sql`update rooms set game = jsonb_set(game, '{rules}', '2')`
    const view = expectOk(await call(db.sql, 'view', players[1].token)).body as RoomView
    expect(view.game).toBeNull()
    expect(await storedRoom()).toMatchObject({ game: null, seat_names: null })
  })

  it('clears a game saved under the old card set instead of crashing on it', async () => {
    const players = await startWith('ace', 'bea', 'cy')
    const [{ game }] = await db.sql`select game from rooms`
    const { rules: _, ...older } = game as Record<string, unknown> & { seats: object[] }
    const old = {
      ...older,
      seats: older.seats.map((s) => ({
        ...s,
        hand: [{ id: 'c1', kind: 'rummage' }],
        extraPlays: 0,
      })),
    }
    await db.sql`update rooms set game = ${db.sql.json(old)}`
    const before = await version()
    const view = expectOk(await call(db.sql, 'view', players[1].token)).body as RoomView
    expect(view.version).toBe(before + 1)
    expect(view.game).toBeNull()
    expect(view.room.seatNames).toBeNull()
    expect(await storedRoom()).toMatchObject({ game: null, seat_names: null, game_number: 1 })
    for (const p of players) expect(await statusOf(p.id)).toBe('seated')
    expectOk(await call(db.sql, 'start', players[0].token))
    expect((await gameOf(players[1])).phase.kind).toBe('play')
  })
})
