import { useId } from 'react'
import type { CSSProperties } from 'react'
import type { Field } from './field.ts'

const STOPS = {
  fade: [
    [0, 1],
    [0.3, 0.86],
    [0.62, 0.42],
    [0.86, 0.12],
    [1, 0],
  ],
  inside: [
    [0, 0.42],
    [0.4, 0.13],
    [1, 0.02],
  ],
  wall: [
    [0, 0.46],
    [0.16, 0.36],
    [0.5, 0.25],
    [1, 0.15],
  ],
} as const

// A wall of mirrors that goes up round a player's cards, strongest on the side facing the piles.
// The glow, the mirrors and the flash are pictures of their own, so each only moves or fades as a
// whole or in small pieces.
export function ForceField({ field, seat }: { field: Field; seat: string }) {
  const id = useId()
  const { box, front, foot } = field
  const ref = (name: string) => `url(#${id}${name})`
  const line = { gradientUnits: 'userSpaceOnUse' as const, x1: front[0], y1: front[1] }
  const margin = 60
  const whole = {
    maskUnits: 'userSpaceOnUse' as const,
    x: -margin,
    y: -margin,
    width: box.w + 2 * margin,
    height: box.h + 2 * margin,
  }
  const blur = (name: string, by: number) => (
    <filter
      id={`${id}${name}`}
      filterUnits="userSpaceOnUse"
      x={whole.x}
      y={whole.y}
      width={whole.width}
      height={whole.height}
    >
      <feGaussianBlur stdDeviation={by} />
    </filter>
  )
  // Bright at the front, gone at the feet, and behind every name and badge.
  const mask = (name: string, soft: boolean) => (
    <>
      <linearGradient id={`${id}${name}fade`} {...line} x2={foot[0]} y2={foot[1]}>
        {STOPS.fade.map(([at, opacity]) => (
          <stop key={at} offset={at} stopColor="#fff" stopOpacity={opacity} />
        ))}
      </linearGradient>
      <mask id={`${id}${name}`} {...whole}>
        <rect
          x={whole.x}
          y={whole.y}
          width={whole.width}
          height={whole.height}
          fill={ref(`${name}fade`)}
        />
        <g filter={soft ? ref('word') : undefined}>
          {field.words.map((word, i) => (
            <rect
              key={i}
              x={word.x}
              y={word.y}
              width={word.w}
              height={word.h}
              rx={Math.min(12, word.h / 2)}
              fill="#000"
            />
          ))}
        </g>
      </mask>
    </>
  )
  const at = (style: Record<string, string | number>) => style as CSSProperties
  return (
    <div
      className="motion-field"
      data-field-seat={seat}
      style={at({
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        '--front': `${front[0]}px ${front[1]}px`,
      })}
    >
      <svg className="field-glow" focusable="false">
        <defs>
          {blur('soft', field.soft)}
          {blur('near', 2)}
          {blur('word', 1.6)}
          {mask('strong', true)}
          {(['inside', 'wall'] as const).map((name) => (
            <linearGradient key={name} id={`${id}${name}`} {...line} x2={foot[0]} y2={foot[1]}>
              {STOPS[name].map(([offset, opacity], i) => (
                <stop
                  key={offset}
                  offset={offset}
                  className={i === 0 ? 'field-light' : 'field-blue'}
                  stopOpacity={opacity}
                />
              ))}
            </linearGradient>
          ))}
        </defs>
        <g mask={ref('strong')}>
          <path d={field.inside} fill={ref('inside')} />
          <path d={field.glow} className="field-deep" filter={ref('soft')} />
          <path d={field.wall} fill={ref('wall')} />
          <path d={field.edge} className="field-edge" filter={ref('near')} />
        </g>
      </svg>
      <svg className="field-mirrors" focusable="false">
        <defs>{mask('mirrors', false)}</defs>
        <g mask={ref('mirrors')}>
          {field.mirrors.map((mirror, i) => (
            <g
              key={i}
              transform={`translate(${mirror.x} ${mirror.y})`}
              opacity={mirror.opacity}
              style={at({ '--back': mirror.back, '--across': mirror.across })}
            >
              <g className="field-mirror">
                <path d={mirror.shape} className="field-pane" />
                <path d={mirror.shine} className="field-shine" fillOpacity={mirror.tone} />
              </g>
              <path d={mirror.shape} className="field-glint" />
              <path d={mirror.shape} className="field-sweep" />
            </g>
          ))}
          {field.rim.map(({ d, back }, i) => (
            <path key={i} d={d} className="field-rim" style={at({ '--back': back })} />
          ))}
        </g>
      </svg>
      <svg className="field-strike" focusable="false">
        <defs>{blur('flash', field.soft * 0.6)}</defs>
        <path d={field.strike} filter={ref('flash')} />
      </svg>
    </div>
  )
}
