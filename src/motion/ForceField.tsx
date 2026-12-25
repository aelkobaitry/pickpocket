import { useId } from 'react'
import type { CSSProperties } from 'react'
import { FADE, SPILL } from './field.ts'
import type { Field } from './field.ts'

const STOPS = {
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

// The glow, the mirrors and the flash are pictures of their own, so the blurs and the mask are only
// drawn once: the glow moves as a whole, and nothing that moves on its own sits in them.
export function ForceField({ field, seat }: { field: Field; seat: string }) {
  const id = useId()
  const { box, front, foot } = field
  const ref = (name: string) => `url(#${id}${name})`
  const line = { gradientUnits: 'userSpaceOnUse' as const, x1: front[0], y1: front[1] }
  const whole = {
    maskUnits: 'userSpaceOnUse' as const,
    x: -SPILL,
    y: -SPILL,
    width: box.w + 2 * SPILL,
    height: box.h + 2 * SPILL,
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
          <linearGradient id={`${id}fade`} {...line} x2={foot[0]} y2={foot[1]}>
            {FADE.map(([offset, opacity]) => (
              <stop key={offset} offset={offset} stopColor="#fff" stopOpacity={opacity} />
            ))}
          </linearGradient>
          <mask id={`${id}strong`} {...whole}>
            <rect
              x={whole.x}
              y={whole.y}
              width={whole.width}
              height={whole.height}
              fill={ref('fade')}
            />
            <g filter={ref('word')}>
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
        <defs>
          <clipPath id={`${id}clear`}>
            <path d={field.clear} clipRule="evenodd" />
          </clipPath>
        </defs>
        <g clipPath={ref('clear')}>
          {field.mirrors.map((mirror, i) => (
            <g
              key={i}
              transform={`translate(${mirror.x} ${mirror.y})`}
              opacity={mirror.fade}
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
          {field.rim.map(({ d, back, fade }, i) => (
            <g key={i} opacity={fade}>
              <path d={d} className="field-rim" style={at({ '--back': back })} />
            </g>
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
