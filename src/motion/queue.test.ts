import { MotionQueue } from './queue.ts'
import type { MotionStep } from './steps.ts'
import { FAST_AFTER, FAST_SPEED, SKIP_AFTER } from './tokens.ts'

const banner = (n: number): MotionStep => ({ kind: 'banner', text: `Explosion ${n}` })

function setup() {
  const played: { text: string; speed: number }[] = []
  const finish: (() => void)[] = []
  const hooks = {
    play: vi.fn((step: MotionStep, speed: number) => {
      played.push({ text: step.kind === 'banner' ? step.text : step.kind, speed })
      return new Promise<void>((done) => finish.push(done))
    }),
    wait: vi.fn(() => Promise.resolve()),
    flushed: vi.fn(),
    idle: vi.fn(),
  }
  const queue = new MotionQueue(hooks)
  // Lands the step now playing and lets the queue move on.
  const land = async () => {
    finish.shift()?.()
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }
  return { queue, hooks, played, land }
}

describe('MotionQueue', () => {
  it('plays steps one at a time, in order, and says when it is done', async () => {
    const { queue, hooks, played, land } = setup()
    queue.push([banner(1), banner(2)])
    expect(played.map((p) => p.text)).toEqual(['Explosion 1'])
    queue.push([banner(3)])
    await land()
    expect(played.map((p) => p.text)).toEqual(['Explosion 1', 'Explosion 2'])
    await land()
    await land()
    expect(played.map((p) => p.text)).toEqual(['Explosion 1', 'Explosion 2', 'Explosion 3'])
    expect(hooks.wait).toHaveBeenCalledTimes(2)
    expect(hooks.idle).toHaveBeenCalledTimes(1)
    expect(queue.pending).toBe(0)
  })

  it('speeds up while steps pile up behind the one playing', async () => {
    const { queue, played, land } = setup()
    const many = Array.from({ length: FAST_AFTER + 2 }, (_, i) => banner(i + 1))
    queue.push(many)
    for (let i = 0; i < many.length; i++) await land()
    expect(played.map((p) => p.speed)).toEqual([FAST_SPEED, FAST_SPEED, 1, 1, 1])
  })

  it('drops everything when the table runs too far ahead, so it shows the truth at once', async () => {
    const { queue, hooks, played, land } = setup()
    queue.push([banner(1), banner(2)])
    queue.push(Array.from({ length: SKIP_AFTER }, (_, i) => banner(i + 3)))
    expect(hooks.flushed).toHaveBeenCalledTimes(1)
    expect(queue.pending).toBe(0)
    // The step cut short settles, and nothing after it plays.
    await land()
    expect(played.map((p) => p.text)).toEqual(['Explosion 1'])
    expect(hooks.idle).not.toHaveBeenCalled()
    queue.push([banner(9)])
    expect(played.map((p) => p.text)).toEqual(['Explosion 1', 'Explosion 9'])
  })

  it('a step that breaks drops the rest and lets the next push play', async () => {
    const { queue, hooks, played } = setup()
    hooks.play.mockImplementationOnce((step: MotionStep) => {
      played.push({ text: step.kind === 'banner' ? step.text : step.kind, speed: 1 })
      return Promise.reject(new Error('no layout'))
    })
    queue.push([banner(1), banner(2)])
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(hooks.flushed).toHaveBeenCalledTimes(1)
    expect(hooks.idle).not.toHaveBeenCalled()
    expect(queue.pending).toBe(0)
    queue.push([banner(3)])
    expect(played.map((p) => p.text)).toEqual(['Explosion 1', 'Explosion 3'])
  })

  it('ignores an empty push', () => {
    const { queue, hooks } = setup()
    queue.push([])
    expect(hooks.play).not.toHaveBeenCalled()
    expect(hooks.idle).not.toHaveBeenCalled()
  })
})
