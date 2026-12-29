import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { StarIcon } from '../table/StarIcon.tsx'
import { coinBurst } from './frames.ts'
import { placeOf } from './places.ts'
import { prefersReducedMotion } from './useReducedMotion.ts'

// Coins burst from each winner's hand once, over the whole table; nothing here takes a press.
export function WinCoins({
  winners,
  you,
  scope,
}: {
  winners: readonly string[]
  you: string | null
  scope: RefObject<HTMLElement | null>
}) {
  const layer = useRef<HTMLDivElement>(null)
  const [done, setDone] = useState(prefersReducedMotion)
  // Smaller over there than at your own hand, and fewer each when several win.
  const [bursts] = useState(() =>
    winners.map((seat) => ({
      seat,
      coins: coinBurst(seat === you ? 1 : 0.55, winners.length > 1 ? 10 : 18),
    })),
  )
  useLayoutEffect(() => {
    const root = scope.current
    if (done || !root || !layer.current || typeof Element.prototype.animate !== 'function') return
    const coins = bursts.flatMap(({ seat, coins }) => coins.map((coin) => ({ seat, coin })))
    const flying = [...layer.current.children].flatMap((child, i) => {
      const el = child as HTMLElement
      const { seat, coin } = coins[i]
      const from = placeOf(root, { at: 'seat', seat }, you)
      if (!from) return []
      Object.assign(el.style, {
        left: `${from.x - coin.size / 2}px`,
        top: `${from.y - coin.size / 2}px`,
      })
      const { duration, delay } = coin
      return [el.animate(coin.frames, { duration, delay, fill: 'both' })]
    })
    let left = false
    void Promise.allSettled(flying.map((animation) => animation.finished)).then(() => {
      if (!left) setDone(true)
    })
    return () => {
      left = true
      flying.forEach((animation) => animation.cancel())
    }
    // Only the first time: a later view of the same finished game changes nothing here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (done) return null
  return (
    <div className="motion-layer win-coins" aria-hidden="true" inert ref={layer}>
      {bursts.flatMap(({ seat, coins }) =>
        coins.map((coin, i) => (
          <span
            key={`${seat} ${i}`}
            className="win-coin"
            style={{ width: coin.size, height: coin.size }}
          >
            <StarIcon />
          </span>
        )),
      )}
    </div>
  )
}
