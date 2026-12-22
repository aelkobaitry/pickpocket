// The motion contract (docs/design/motion.md). index.css holds the same values as CSS variables.
export const QUICK_MS = 160
export const MOVE_MS = 520
export const REVEAL_MS = 380
export const STAGGER_MS = 70
export const EASE_OUT_POINTS = [0.2, 0.8, 0.2, 1] as const
export const EASE_OUT = `cubic-bezier(${EASE_OUT_POINTS.join(', ')})`
// How high a card arcs on its way, in px.
export const ARC_PX = 30

// A played card: up to the middle, held there for everyone to read, then down to its pile.
export const LIFT_MS = MOVE_MS
export const SHOW_MS = 700
export const LAND_MS = 380
// One Corpse Explosion round's banner, and the bursts on the seats it hits.
export const BANNER_MS = 900
export const BANNER_LEAD_MS = 450
export const BURST_MS = 700

// The pause between steps, so each one reads.
export const STEP_GAP_MS = 120
// With this many steps waiting, the queue plays them faster; past SKIP_AFTER it drops them all.
export const FAST_AFTER = 3
export const FAST_SPEED = 2
export const SKIP_AFTER = 12
