import { Children } from 'react'
import type { CSSProperties, ReactNode } from 'react'

interface HandProps {
  label?: string
  children: ReactNode
}

export function Hand({ label = 'Your hand', children }: HandProps) {
  const count = Children.count(children)
  return (
    <div className="hand" role="group" aria-label={label} style={{ '--n': count } as CSSProperties}>
      {children}
    </div>
  )
}
