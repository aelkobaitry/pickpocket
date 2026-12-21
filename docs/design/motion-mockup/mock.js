{
  const CARDS = {
    pickpocket: ['Pickpocket', "Look at another player's hand and steal 1 card.", 'common'],
    burgle: ['Burgle', 'Steal 2 random cards from another player.', 'common'],
    'city-tax': ['City Tax', 'Every other player must give you 1 card of their choice.', 'common'],
    'decoy-trap': [
      'Decoy Trap',
      'Play at any time to counter the effect of another card (including all modifying cards with it).',
      'common',
    ],
    'giant-shield': [
      'Giant Shield',
      "You are immune to other player's card effects until your next turn.",
      'common',
    ],
    'looting-spree': [
      'Looting Spree',
      'Choose a card rarity, then steal 1 random card from another player. If it matches, repeat this effect on the same player.',
      'rare',
    ],
    'corpse-explosion': [
      'Corpse Explosion',
      'Take 1 random card from every other player and discard them. If this eliminates a player, repeat this effect.',
      'rare',
    ],
    'raise-dead': [
      'Raise Dead',
      'Discard your hand, then shuffle the discard pile and draw 6 cards.',
      'legendary',
    ],
    'tactical-planning': ['Tactical Planning', 'Next turn, take an extra turn.', 'legendary'],
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const W = 340 // felt width inside the frame
  const SMALL = [26, 37],
    PILE = [52, 73],
    HAND = [54, 76],
    BIG = [124, 174]

  function el(cls, parent, html) {
    const e = document.createElement('div')
    e.className = cls
    if (html !== undefined) e.innerHTML = html
    if (parent) parent.appendChild(e)
    return e
  }

  function card(kind, [w, h], opts = {}) {
    const c = el('card')
    c.style.width = w + 'px'
    c.style.height = h + 'px'
    if (!kind) {
      c.classList.add('back')
      c.style.backgroundImage = 'url(cards/back.webp)'
      return c
    }
    const [name, text, rarity] = CARDS[kind]
    c.classList.add('face')
    c.dataset.r = rarity
    const art = el('art', c)
    art.style.backgroundImage = `url(cards/${kind}.webp)`
    if (opts.text) {
      c.classList.add('txt')
      art.style.height = opts.artH + 'px'
      const nm = el('nm', c)
      nm.textContent = name
      nm.style.fontSize = opts.nameSize + 'px'
      const tx = el('tx', c)
      tx.textContent = text
      tx.style.fontSize = opts.textSize + 'px'
    } else if (opts.named) {
      const nm = el('nm', c)
      nm.textContent = name
    }
    return c
  }

  function place(c, x, y, rot = 0, scale = 1) {
    const w = parseFloat(c.style.width),
      h = parseFloat(c.style.height)
    c.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px) rotate(${rot}deg) scale(${scale})`
    c._pos = { x, y, rot }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  // One table, laid out on the felt. Seats: Fox top, Magpie left, Raven right, you at the bottom.
  function table(frame, layout = {}) {
    frame.innerHTML = ''
    const felt = el('felt', frame)
    const midY = layout.midY ?? 360
    const seats = {
      fox: { name: 'Fox', x: W / 2, y: layout.topY ?? 92, base: 180, nameDy: 52 },
      magpie: { name: 'Magpie', x: 46, y: midY - 20, base: 90, nameDy: 64 },
      raven: { name: 'Raven', x: W - 46, y: midY - 20, base: -90, nameDy: 64 },
    }
    for (const s of Object.values(seats)) {
      s.layer = el('abs', felt)
      s.label = el('seat-name', felt)
      s.label.textContent = s.name
      s.label.style.left = s.x + 'px'
      s.label.style.top = s.y + s.nameDy + 'px'
      s.badge = el('badge', felt)
      s.cards = []
    }
    const deck = { x: W / 2 - 42, y: midY }
    const discard = { x: W / 2 + 42, y: midY }
    const deckCard = card(null, PILE)
    place(deckCard, deck.x, deck.y)
    felt.appendChild(deckCard)
    const deckShadow = card(null, PILE)
    place(deckShadow, deck.x + 3, deck.y + 3)
    felt.insertBefore(deckShadow, deckCard)
    for (const [p, t] of [
      [deck, 'DECK'],
      [discard, 'DISCARD'],
    ]) {
      const l = el('pile-label', felt)
      l.textContent = t
      l.style.left = p.x + 'px'
      l.style.top = p.y + 44 + 'px'
    }
    const status = el('status', felt)
    status.style.top = (layout.statusY ?? 520) + 'px'
    const handbox = el('handbox', felt)
    const you = el('you', felt, 'Wren <small></small>')
    you.style.top = (layout.youY ?? 690) + 'px'
    const t = {
      felt,
      seats,
      deck,
      discard,
      status,
      handbox,
      you,
      hand: [],
      discardTop: null,
      handY: layout.handY ?? 628,
    }

    t.fan = (key, n) => {
      const s = seats[key]
      s.cards.forEach((c) => c.remove())
      s.cards = []
      for (let i = 0; i < n; i++) {
        const c = card(null, SMALL)
        const spread = (i - (n - 1) / 2) * 8
        const a = ((s.base + spread) * Math.PI) / 180
        // Each back sits on an arc round a point behind the seat, facing the piles.
        const r = 30
        const x = s.x + Math.sin(a) * r * 0.9 - Math.sin((s.base * Math.PI) / 180) * r * 0.9
        const y = s.y - Math.cos(a) * r * 0.9 + Math.cos((s.base * Math.PI) / 180) * r * 0.9
        place(c, x, y, s.base + spread)
        s.layer.appendChild(c)
        s.cards.push(c)
      }
      s.badge.textContent = n
      const off = { fox: [24, 20], magpie: [20, 30], raven: [-20, 30] }[key]
      s.badge.style.left = s.x + off[0] + 'px'
      s.badge.style.top = s.y + off[1] + 'px'
      s.badge.style.visibility = 'visible'
    }

    t.active = (key) => {
      for (const [k, s] of Object.entries(seats)) s.label.classList.toggle('active', k === key)
    }

    t.setDiscard = (kind) => {
      t.discardTop?.remove()
      t.discardTop = kind ? card(kind, PILE, { named: true }) : null
      if (t.discardTop) {
        place(t.discardTop, discard.x, discard.y)
        felt.insertBefore(t.discardTop, status)
      }
    }

    // Your hand: a fan of art-only cards as today.
    t.setHand = (kinds) => {
      t.hand.forEach((c) => c.remove())
      t.hand = kinds.map((k) => {
        const c = card(k, HAND)
        c.style.transition = reduced ? 'none' : 'transform .45s var(--ease-out)'
        handbox.appendChild(c)
        return c
      })
      t.layoutHand()
    }
    t.handSpot = (i, n) => {
      const step = Math.min(36, 250 / Math.max(n - 1, 1))
      const k = i - (n - 1) / 2
      return { x: W / 2 + k * step, y: t.handY + Math.abs(k) * Math.abs(k) * 1.4, rot: k * 4 }
    }
    t.layoutHand = () => {
      const n = t.hand.length
      t.hand.forEach((c, i) => {
        const p = t.handSpot(i, n)
        place(c, p.x, p.y, p.rot)
        c.style.zIndex = i + 1
      })
      you.querySelector('small').textContent = n + ' cards'
    }
    return t
  }

  // Moves a temporary card from one spot to another, optionally turning it face up on the way.
  async function fly(t, from, to, opts = {}) {
    const size = opts.size ?? SMALL
    const toSize = opts.toSize ?? size
    const c = card(
      opts.flipTo ? null : (opts.kind ?? null),
      size,
      opts.kind && !opts.flipTo ? { named: true } : {},
    )
    c.style.zIndex = 50
    t.felt.appendChild(c)
    const w = size[0],
      h = size[1]
    const sx = toSize[0] / size[0]
    const fromT = `translate(${from.x - w / 2}px, ${from.y - h / 2}px) rotate(${from.rot ?? 0}deg)`
    const toT = `translate(${to.x - w / 2}px, ${to.y - h / 2}px) rotate(${to.rot ?? 0}deg) scale(${sx})`
    if (reduced) {
      c.remove()
      return
    }
    const dur = opts.dur ?? 520
    const midT = `translate(${(from.x + to.x) / 2 - w / 2}px, ${(from.y + to.y) / 2 - h / 2 - 30}px) rotate(${((from.rot ?? 0) + (to.rot ?? 0)) / 2}deg) scale(${((1 + sx) / 2) * 1.08})`
    const anim = c.animate(
      [{ transform: fromT }, { transform: midT, offset: 0.5 }, { transform: toT }],
      { duration: dur, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' },
    )
    if (opts.flipTo) {
      setTimeout(() => {
        const face = card(opts.flipTo, size)
        c.className = face.className
        c.dataset.r = face.dataset.r
        c.style.backgroundImage = ''
        c.innerHTML = face.innerHTML
      }, dur * 0.5)
    }
    await anim.finished
    c.remove()
  }

  async function show(t, from, kind) {
    const center = { x: W / 2, y: t.deck.y - 10 }
    await fly(t, from, center, { kind, size: SMALL, toSize: BIG, dur: 480 })
    const big = card(kind, BIG, { text: true, artH: 84, nameSize: 14, textSize: 11 })
    big.style.zIndex = 45
    place(big, center.x, center.y)
    t.felt.appendChild(big)
    if (!reduced)
      big.animate(
        [{ transform: big.style.transform }, { transform: big.style.transform + ' scale(1.03)' }],
        { duration: 300, direction: 'alternate', iterations: 2 },
      )
    await sleep(900)
    big.remove()
    await fly(
      t,
      center,
      { x: t.discard.x, y: t.discard.y },
      { kind, size: BIG, toSize: PILE, dur: 420 },
    )
    t.setDiscard(kind)
  }

  // Runs a looping scene; a new run cancels the old one.
  function loop(frame, scene, period) {
    let gen = 0
    const run = async () => {
      const my = ++gen
      const alive = () => my === gen && frame.isConnected
      await scene(alive)
      if (!alive()) return
      if (reduced) return
      await sleep(Math.max(0, period))
      if (alive()) run()
    }
    run()
    return () => run()
  }

  // Section 1: whose turn it is.
  function turnScene(frame, cue) {
    return async (alive) => {
      const t = table(frame)
      t.fan('fox', 5)
      t.fan('magpie', 7)
      t.fan('raven', 6)
      t.setDiscard('city-tax')
      t.setHand([
        'pickpocket',
        'burgle',
        'decoy-trap',
        'giant-shield',
        'looting-spree',
        'raise-dead',
      ])
      t.active('magpie')
      t.status.textContent = 'Waiting for Magpie to play a card…'
      const aura = el('aura', t.felt)
      const spot = cue === 'spot' ? el('spot', t.felt) : null
      let token
      if (cue === 'token') {
        token = el('token', t.felt, 'TURN')
        const s = t.seats.magpie
        token.style.transform = `translate(${s.x + 14}px, ${s.y + 84}px)`
      }
      await sleep(1100)
      if (!alive()) return
      const m = t.seats.magpie
      t.fan('magpie', 6)
      await show(t, { x: m.x, y: m.y, rot: 90 }, 'pickpocket')
      if (!alive()) return
      await sleep(300)
      t.active(null)
      t.status.textContent = ''
      // Your turn starts.
      const pill = el('pill pop', t.felt, 'Your turn · 60s')
      pill.style.top = t.handY - 78 + 'px'
      if (cue === 'aura') aura.classList.add('on')
      if (cue === 'spot') {
        spot.classList.add('on')
        t.handbox.classList.add('lift')
      }
      if (cue === 'token') {
        const to = `translate(${W / 2 + 70}px, ${t.handY - 78}px)`
        if (!reduced)
          await token.animate([{ transform: token.style.transform }, { transform: to }], {
            duration: 750,
            easing: 'cubic-bezier(.3,1.4,.5,1)',
            fill: 'forwards',
          }).finished
        token.style.transform = to
        aura.classList.add('flash')
      }
      t.status.textContent = 'Play a card'
      await sleep(400)
      if (!alive()) return
      await fly(t, { x: t.deck.x, y: t.deck.y }, t.handSpot(6, 7), {
        size: PILE,
        toSize: HAND,
        flipTo: 'tactical-planning',
      })
      t.setHand([
        'pickpocket',
        'burgle',
        'decoy-trap',
        'giant-shield',
        'looting-spree',
        'raise-dead',
        'tactical-planning',
      ])
      await sleep(3400)
    }
  }

  // Section 2: cards that always show their text.
  function textScene(frame, mode) {
    return async (alive) => {
      const kinds = [
        'pickpocket',
        'burgle',
        'city-tax',
        'decoy-trap',
        'giant-shield',
        'looting-spree',
        'raise-dead',
      ]
      const midY = mode === 'row' ? 300 : 262
      const t = table(frame, { midY, topY: 78, statusY: midY + 74, youY: 686 })
      t.fan('fox', 5)
      t.fan('magpie', 7)
      t.fan('raven', 6)
      t.setDiscard('city-tax')
      t.active('magpie')
      t.status.textContent = 'Waiting for Magpie to play a card…'
      t.you.querySelector('small').textContent = kinds.length + ' cards'
      let box
      if (mode === 'row') {
        box = el('strip', t.felt)
        box.style.top = '452px'
        box.style.pointerEvents = 'auto'
        kinds.forEach((k, i) => {
          const c = card(k, [104, 162], { text: true, artH: 58, nameSize: 11, textSize: 10 })
          c.classList.add('rise')
          c.style.setProperty('--i', i)
          box.appendChild(c)
        })
        const hint = el('hint', t.felt, 'Swipe for more →')
        hint.style.top = '638px'
        if (!reduced) {
          await sleep(2200)
          if (!alive()) return
          box.scrollTo({ left: 400, behavior: 'smooth' })
          await sleep(2000)
          if (!alive()) return
          box.scrollTo({ left: 0, behavior: 'smooth' })
          await sleep(2400)
        }
      } else {
        box = el('grid', t.felt)
        box.style.top = '388px'
        kinds.forEach((k, i) => {
          const c = card(k, [76, 136], { text: true, artH: 40, nameSize: 9, textSize: 8 })
          c.classList.add('rise')
          c.style.setProperty('--i', i)
          box.appendChild(c)
        })
        await sleep(6600)
      }
    }
  }

  // Section 3: cards moving, ending with Corpse Explosion round by round.
  function motionScene(frame, beatsEl) {
    const beat = (i) =>
      beatsEl.querySelectorAll('li').forEach((li, j) => li.classList.toggle('on', j === i))
    return async (alive) => {
      const t = table(frame)
      let counts = { fox: 5, magpie: 2, raven: 6 }
      t.fan('fox', counts.fox)
      t.fan('magpie', counts.magpie)
      t.fan('raven', counts.raven)
      t.setDiscard('city-tax')
      let hand = ['pickpocket', 'decoy-trap', 'burgle', 'giant-shield', 'raise-dead']
      t.setHand(hand)
      t.active(null)
      t.status.textContent = 'Your turn'
      beat(-1)
      await sleep(800)
      if (!alive()) return

      beat(0)
      await fly(t, { x: t.deck.x, y: t.deck.y }, t.handSpot(hand.length, hand.length + 1), {
        size: PILE,
        toSize: HAND,
        flipTo: 'looting-spree',
      })
      hand = [...hand, 'looting-spree']
      t.setHand(hand)
      await sleep(700)
      if (!alive()) return

      beat(1)
      const bi = hand.indexOf('burgle')
      const from = { ...t.hand[bi]._pos }
      hand = hand.filter((k) => k !== 'burgle')
      t.setHand(hand)
      t.status.textContent = 'You played Burgle on Fox'
      await show(t, from, 'burgle')
      if (!alive()) return
      await sleep(300)

      beat(2)
      const f = t.seats.fox
      for (const k of ['city-tax', 'giant-shield']) {
        counts.fox -= 1
        t.fan('fox', counts.fox)
        await fly(t, { x: f.x, y: f.y, rot: 180 }, t.handSpot(hand.length, hand.length + 1), {
          toSize: HAND,
          flipTo: k,
          dur: 560,
        })
        hand = [...hand, k]
        t.setHand(hand)
        if (!alive()) return
      }
      await sleep(800)
      if (!alive()) return

      beat(3)
      t.active('raven')
      t.status.textContent = 'Raven played Corpse Explosion'
      const r = t.seats.raven
      counts.raven -= 1
      t.fan('raven', counts.raven)
      await show(t, { x: r.x, y: r.y, rot: -90 }, 'corpse-explosion')
      if (!alive()) return
      await sleep(300)

      const youPos = { x: W / 2, y: t.handY }
      for (let round = 1; round <= 2; round++) {
        beat(3 + round)
        el('banner', t.felt, 'Explosion ' + round)
        await sleep(450)
        if (!alive()) return
        const hit = ['magpie', 'fox'].filter((k) => counts[k] > 0)
        const flights = []
        for (const k of hit) {
          const s = t.seats[k]
          const b = el('burst', t.felt)
          b.style.left = s.x + 'px'
          b.style.top = s.y + 'px'
          counts[k] -= 1
          t.fan(k, counts[k])
          if (counts[k] === 0) {
            s.badge.textContent = '0'
            s.label.textContent = s.name + ' · out at turn end'
          }
          flights.push(
            fly(
              t,
              { x: s.x, y: s.y, rot: s.base },
              { x: t.discard.x, y: t.discard.y },
              { toSize: PILE },
            ),
          )
          setTimeout(() => b.remove(), 800)
        }
        const yb = el('burst', t.felt)
        yb.style.left = youPos.x + 'px'
        yb.style.top = youPos.y + 'px'
        setTimeout(() => yb.remove(), 800)
        const lost = hand[0]
        const lp = { ...t.hand[0]._pos }
        hand = hand.slice(1)
        t.setHand(hand)
        flights.push(
          fly(t, lp, { x: t.discard.x, y: t.discard.y }, { kind: lost, size: HAND, toSize: PILE }),
        )
        await Promise.all(flights)
        t.setDiscard(lost)
        await sleep(round === 1 ? 900 : 1500)
        if (!alive()) return
      }
      t.active(null)
      t.status.textContent = 'Magpie has no cards left'
      await sleep(1600)
    }
  }

  const restarts = {}
  for (const frame of document.querySelectorAll('.frame[data-mock]')) {
    const m = frame.dataset.mock
    const scene =
      m === 'motion'
        ? motionScene(frame, document.getElementById('beats'))
        : m === 'row' || m === 'grid'
          ? textScene(frame, m)
          : turnScene(frame, m)
    restarts[m] = loop(frame, scene, 400)
  }
  document.getElementById('replay').addEventListener('click', () => restarts.motion())
}
