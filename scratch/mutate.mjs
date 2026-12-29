// Breaks the game one way, to see whether the browser tests notice. Scratch only.
import { readFileSync, writeFileSync } from 'node:fs'
const swap = (file, from, to) => {
  const text = readFileSync(file, 'utf8')
  if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
  writeFileSync(file, text.replace(from, () => to))
}
const css = (rule) => writeFileSync('src/look.css', readFileSync('src/look.css', 'utf8') + '\n' + rule + '\n')
export const breaks = {
  'none': () => {},
  'none-2': () => {},
  'none-3': () => {},
  'cancelled-card-too-tall': () => css(':root:root .window-panel[data-state="cancelled"] { min-height: 420px; }'),
  'watchers-result-too-tall': () => css(':root:root .over-next { min-height: 300px; flex-shrink: 0; }'),
  'twenty-cards-scroll': () => swap('src/table/Hand.tsx', 'data-scroll={scrolls || undefined}', 'data-scroll={true}'),
  'blind-pick-one-off': () => swap('src/play/ChoicePanel.tsx', 'onClick={() => choice.toggleSpot(i, spot)}', 'onClick={() => choice.toggleSpot(i, spot === 0 ? 0 : spot - 1)}'),
  'others-never-hear': () => swap('src/live/liveRoom.ts', 'if (reply && current(gen)) noteVersion(reply.version)', ''),
  'private-rooms-listed': () => swap('server/rooms.ts', 'isPublic: room.is_public as boolean,', 'isPublic: true,'),
  'removed-can-return': () => swap('server/endpoints.ts', '      refuseRemoved(d, removed)\n', ''),
  'hand-order-forgotten': () => swap('src/play/useArrange.ts', "await api.action({ type: 'arrange', order })", 'await Promise.resolve()'),
  'preview-in-live-build': () => swap('src/main.tsx', "import App from './App.tsx'", "import App from './App.tsx'\nimport { previewView } from './preview/previewGame.ts'\nObject.assign(window, { previewView })"),
  'kitties-stand-still': () => swap('src/live/liveRoom.ts', '(phase.kittyAt ?? phase.deadline)', '(phase.kittyAt ? phase.deadline + 9e6 : phase.deadline)'),
  'chat-lost-on-reload': () => swap('src/live/liveChat.ts', 'export const CHAT_POLL_MS = 5_000', 'export const CHAT_POLL_MS = 5_000_000'),
  'tap-plays-at-once': () => swap('src/table/PlayerHand.tsx', "lastInput.current === 'mouse' ? 'mouse' : 'touch'", "'mouse'"),
  'phone-too-wide': () => css('@media (max-width: 379px) { .table-header { min-width: 400px; } }'),
  'phone-on-side-hand-cut': () => css('@media (orientation: landscape) and (max-height: 500px) { :root:root .hand { translate: 0 40px; } }'),
  'small-touch-targets': () => css('@media (pointer: coarse) { :root:root:root .button { min-height: 34px; height: 34px; } }'),
  'short-laptop-status-over-piles': () => css('@media (min-width: 900px) and (min-height: 600px) and (max-height: 679px) { :root:root .play-status { translate: 0 -60px; } }'),
  'seats-off-circle': () => css('@media (min-width: 900px) { :root:root .seat-slot[data-seat-index="0"] { translate: 24px 30px; } .x { translate: 24px 30px; } }'),
  'chat-covers-hand': () => css(':root:root .chat { bottom: 120px; right: 30vw; }'),
  'coin-over-name': () => css(':root:root .turn-coin { translate: -2.5em 0; }'),
  'card-text-too-long': () => css(':root:root:root .card-text { font-size: 1.6em !important; }'),
  'raised-card-covers-question': () => css('@media (hover: hover) { :root:root .player-hand button.card-raised { translate: 0 -140px; } }'),
  'force-field-off-screen': () => css(':root:root .motion-field { margin-top: -300px; }'),
  'glow-gone': () => css(':root:root .turn-aura { background-image: none !important; }'),
  'book-page-overflows': () => css(':root:root .book-text { font-size: 1.5em !important; }'),
  'flying-cards-take-presses': () => css(':root:root .motion-card { pointer-events: auto !important; }'),
  'dialog-off-screen': () => css('@media (max-height: 500px) { :root:root .dialog { min-height: 480px; } }'),
  'dark-fade-on-full-art': () => css('.card[data-art="full"] .card-art::after { content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / 0.3); }'),
  'back-to-lobby-dead': () => swap('server/endpoints.ts', 'change = backToLobby', 'change = () => {}'),
}
if (process.argv[2] === 'list') console.log(JSON.stringify(Object.keys(breaks)))
else breaks[process.argv[2]]()
