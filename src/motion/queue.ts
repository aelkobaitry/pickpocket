import type { MotionStep } from './steps.ts'
import { FAST_AFTER, FAST_SPEED, SKIP_AFTER, STEP_GAP_MS } from './tokens.ts'

export interface QueueHooks {
  // Plays one step at the given speed (1 is normal) and settles once it has landed or was cut.
  play(step: MotionStep, speed: number): Promise<void>
  wait(ms: number): Promise<void>
  // Everything still to play was dropped: the table shows the truth at once.
  flushed(): void
  // The last step landed.
  idle(): void
}

// It never holds up the game: when the table changes faster than the steps can play, they speed
// up, and past a point the rest are dropped.
export class MotionQueue {
  private steps: MotionStep[] = []
  private running = false
  private round = 0
  private readonly hooks: QueueHooks

  constructor(hooks: QueueHooks) {
    this.hooks = hooks
  }

  get pending(): number {
    return this.steps.length
  }

  get busy(): boolean {
    return this.running
  }

  push(steps: readonly MotionStep[]): void {
    if (steps.length === 0) return
    if (this.steps.length + steps.length > SKIP_AFTER) {
      this.flush()
      return
    }
    this.steps.push(...steps)
    if (!this.running) void this.run()
  }

  flush(): void {
    this.round++
    this.steps = []
    this.running = false
    this.hooks.flushed()
  }

  private async run(): Promise<void> {
    this.running = true
    const round = this.round
    try {
      while (this.steps.length > 0) {
        const step = this.steps.shift()!
        const speed = this.steps.length >= FAST_AFTER ? FAST_SPEED : 1
        await this.hooks.play(step, speed)
        if (round !== this.round) return
        if (this.steps.length > 0) await this.hooks.wait(STEP_GAP_MS / speed)
        if (round !== this.round) return
      }
    } catch {
      // A step that breaks must not leave cards held back: the table shows the truth at once.
      if (round === this.round) this.flush()
      return
    }
    this.running = false
    this.hooks.idle()
  }
}
