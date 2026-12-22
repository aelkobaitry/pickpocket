# Pickpocket: rules for agents

Every agent reads this before working in the repo. Keep it short; the spec has the detail.

## Product

- The spec is the source of truth for rules, cards and screens. Rules agreed with the owner are copied into `docs/rules.md` once the engine lands.
- Look: cream cards on a table of damp dungeon stone with a dim light from above, in a dark timber rim (`src/table/dungeon.svg`, drawn by `scripts/dungeon-svg.mjs`; run it again after changing it). Panels over the table (the discard viewer) use the same stone. The join and lobby screens stand on the same stone (`.stone` in `src/index.css`).
- Motion: every card movement animates over the table (`src/motion/`): the steps come only from the change between two views and their new log entries, never from hidden cards. The layer never takes a press or holds up the game, and the table always ends on the truth. Your turn glows gold round the table, with a "Your turn" pill and timer over your hand. A gold coin with a star sits right of the name of whoever's turn it is, yours too, and slides to the next name as the turn passes. Tokens and choreography are the contract in `docs/design/motion.md`; reduced motion means no travel and no pulse.
- Every face-up card, at every size, shows its art on top with its name and rules below (small faces in your hand, on the discard pile and in front of seats too; a small face may cut long rules at its foot). A picture still loading shows a placeholder in the card back's colours and fades in. On a phone the hand's cards are a bit bigger so the rules can nearly be read; on a computer they stay the same size and pointing at one enlarges it.
- How to play (`src/rules/`), a button on the join screen and in the lobby, opens an old leather rule book: a contents page, a page per rule section, then every card in the standard deck (`config/deck.json`, since browsers never read `deck_cards`) with its art, name and printed text only (rulings stay in the README and `docs/rules.md`). Pages are cut by measuring (`bookLayout.ts`), one at a time on a phone and two side by side on a computer; nothing may run past a page. Its type is IM Fell English, served from `src/assets/fonts/`. Its facts match the README's "How to play"; change both together. Tests keep the README's card list in step with `cards.ts` and `config/deck.json`, and its card rulings and numbers with `src/rules/rulesText.ts` (`CARD_RULINGS`, `DEFAULT_GAME_CONFIG`).
- A Giant Shield in front of a seat shows on a computer, glowing gold; a phone leaves cards in front of seats out. Every shielded name gets a gold "Shielded" badge instead of a text mark. The table names no host (the lobby does).
- On a computer the status line and the log sit together in a dock beside your hand, bottom right, and never cover it.
- Card art comes from the owner's slides: `src/assets/cards/<card id>.webp`, `<card id>-full.webp` for the full-art copies (`fullArt` on the card) and `back.webp`. A card without a picture keeps the glyph look. Rarity is the border colour.
- Must work well on a phone. Phone portrait is the main layout.
- Card names and effects will change often. Cards are defined as data in one place (`src/game/cards.ts`); the engine never hard-codes a card's name. Which cards are in the deck, and how many of each, is the `deck_cards` table, which the owner edits in Supabase; `config/deck.json` holds its starting values and is the fallback.
- A new card needs a `deck_cards` row, added by its own migration (and to `config/deck.json`).

## Architecture

- Front end: React + TypeScript with Vite, in `src/`.
- Rules engine: pure TypeScript in `src/game/`. No I/O, no clock, no `Math.random`: time and randomness are passed in, so every rule is unit-testable and replayable.
- Server: Vercel functions in `api/`, shared server code in `server/`. The server owns all game state, timers and hidden hands.
- Database: Supabase Postgres, migrations in `supabase/migrations/`. Only the server reads or writes game tables (no browser access, row-level security on with no public policies).
- Live updates: a broadcast that says only "the table changed" (a version number). Each browser then fetches its own view. Never broadcast a hand or a card identity a player shouldn't see.
- Secrets: server-side only. Never give one a name the frontend bundler exposes (`VITE_`, `NEXT_PUBLIC_`).

## Conventions

- Relative imports in `api/`, `server/` and `src/game/` end in `.js`: Vercel runs `api/` as Node ES modules.
- Code comments: never explain what the code does. Only context the code can't show, one or two lines at most.
- No personal names, emails, account ids or keys anywhere in the repo. The repo is public.
- The fonts' licence, `src/assets/fonts/OFL.txt`, must stay beside them. Its copyright line is the licence's own text, not a personal name in code.

## Checks

- Before every PR: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, plus `npm run test:db`, `npm run test:server` and `npm run test:e2e` (after the build) when a Postgres is at hand (`DATABASE_URL`). CI runs them all; the end-to-end job uploads screenshots of `/`, `?preview=3`, `?preview=6`, `?preview=cards`, `?preview=combo`, `?preview=discard`, `?preview=your-turn` and `?preview=how-to-play` at phone and desktop size.
- Screen PRs add or update their end-to-end flow and attach phone and desktop screenshots.
- `?preview=<mode>` shows the table with made-up data (`src/preview/Preview.tsx`): `2` to `6` (players), `hand`, `huge`, `watch`, `window` (a Decoy Trap to answer, glowing in your hand), `counter` (a Counterattack to answer), `pair` (picking Dual Wield's partner), `combo` (Full Combo's second player), `marks` (skips, extra turns, No Retreat), `choice` (same as `pickpocket`), `give`, `discard` (Recycle's discard pick), `rarity`, `more` (an optional play with End turn), `retreat` (No Retreat's optional second play), `shield` (a Giant Shield in front of every seat still in, and two in front of you and the next seat), `shield-2` to `shield-5` (the same with fewer players), `pick-wait`, `blind` (a face-down pick from Fox's hand), `blind-explosion` (Corpse Explosion's second round, a face-down card from each player), `blind-wait` (Magpie picking face down from your hand), `loot-again` (Looting Spree asking for a rarity again after a match), `discard-pile` (the discard pile opened over the table, 15 cards face up), `discard-pile-empty` (the same, emptied while open), `your-turn` (your turn just started: the glow and the pill), `motion` (a short scripted game on a loop: a draw, a play to the pile, a steal and a two-round Corpse Explosion), `over`, `over-tie`, `over-host`, `over-watch`, `cards` (every face in each look: large, a phone hand's biggest cards, your hand, small and in front of a seat, with the full-art copies and the back) and `how-to-play` (the join screen with the How to play book open on its contents). Add a new screen state here and to `e2e/layout.spec.ts`.
- `e2e/layout.spec.ts` holds every screen to the phone rules at 360x740, 390x844 and 844x390: no sideways scroll, touch targets of 44x44 CSS px, and the hand, piles, seats, status and buttons on screen. The table previews also get those checks, minus touch targets, at desktop sizes, and `tableShape` checks each seat fans one back per card facing the piles, seats run evenly clockwise around the piles and the log sits bottom right. `frontCards` keeps the cards in front of a seat inside that seat, clear of everything but each other, on the fan's side nearer the piles; `seatMarks` checks the one turn coin sits right of its name clear of everything, a shield badge per shielded seat, the marks on dark pills, no cards in front on a phone and a glow on them on a computer; `dockClear` keeps the computer's dock beside your hand and off its cards, enlarged or dragged; `readyCards` checks the cards that can answer a window rise out of the fan with a still glow (rising without a slide under reduced motion) and don't cover the window panel. `discardViewerChecks` holds the discard pile's viewer to the same rules, and `rulesDialogChecks` the How to play book, touch targets counted only inside it, since the screen under it can't be pressed; `rulesFit` turns to its last page, checking nothing runs past a page and every card shows on one. `motionClear`, sampled through the `motion` preview's loop, checks that nothing the motion draws covers a control or scrolls the page.

## Lessons from review

One line each, added when the reviewer flags the same kind of problem twice.
