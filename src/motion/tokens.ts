// The motion contract (docs/design/motion.md). index.css holds the same values as CSS variables.
export const QUICK_MS = 160
export const MOVE_MS = 520
export const REVEAL_MS = 380
export const STAGGER_MS = 70
export const EASE_OUT_POINTS = [0.2, 0.8, 0.2, 1] as const
export const EASE_OUT = `cubic-bezier(${EASE_OUT_POINTS.join(', ')})`
// Past its end and back, for what a finger lets go of.
export const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)'
// A pressed button: down, held at least this long in all however quick the tap, and back up.
export const PRESS_DOWN_MS = 80
export const PRESS_HOLD_MS = 120
export const PRESS_UP_MS = 240
// How high a card arcs on its way, in px.
export const ARC_PX = 30

// A played card: up to the middle, held there for everyone to read, then down to its pile.
export const LIFT_MS = MOVE_MS
export const SHOW_MS = 700
export const LAND_MS = 380
// Cards taken from you: up from your hand, held there face up to be read, then off to their taker.
// One card is held this long, each more adds a little, and they never pass the last number.
export const LOST_SHOW_MS = 1400
export const LOST_MORE_MS = 400
export const LOST_MOST_MS = 3000
// One Corpse Explosion round's banner, and the bursts on the seats it hits.
export const BANNER_MS = 900
export const BANNER_LEAD_MS = 450
export const BURST_MS = 700
// A game's first hands: how long a card flies, the pause between two, and the longest all of them
// may take to leave the deck, so six players wait no longer than two.
export const DEAL_MS = 440
export const DEAL_GAP_MS = 48
export const DEAL_MOST_MS = 1350
// The force field over a player whose Giant Shield goes up.
export const FIELD_MS = 1900
export const FIELD_LEAD_MS = 600

// The chat: its box opens out of its button and closes back into it, and new lines push the rest up.
export const CHAT_OPEN_MS = 260
export const CHAT_CLOSE_MS = 170
export const CHAT_PUSH_MS = 220

// The pause between steps, so each one reads.
export const STEP_GAP_MS = 120
// With this many steps waiting, the queue plays them faster; past SKIP_AFTER it drops them all.
export const FAST_AFTER = 3
export const FAST_SPEED = 2
export const SKIP_AFTER = 12

// The rule book (How to play): it rises, its cover swings open, pages turn over the spine.
export const BOOK_RISE_MS = 420
export const BOOK_OPEN_MS = 700
export const PAGE_TURN_MS = 620
export const BOOK_CLOSE_MS = 260
export const PAGE_EASE = 'cubic-bezier(0.45, 0.05, 0.35, 1)'
export const COVER_EASE = 'cubic-bezier(0.45, 0.05, 0.3, 1)'
