import { render } from '@testing-library/react'
import { CountdownBar } from './CountdownBar'

const drain = () => document.querySelector<HTMLElement>('.window-bar > span')!.style

test('the bar drains from what is left to empty over the time left', () => {
  render(<CountdownBar deadline={7_000} fullMs={7_000} now={() => 3_500} />)
  expect(drain().getPropertyValue('--left')).toBe('0.5')
  expect(drain().getPropertyValue('--ms')).toBe('3500ms')
  expect(drain().getPropertyValue('--steps')).toBe('4')
})

test('a refetch with the same deadline keeps the running drain; a new deadline starts over', () => {
  let now = 0
  const { rerender } = render(<CountdownBar deadline={7_000} fullMs={7_000} now={() => now} />)
  const first = document.querySelector('.window-bar > span')
  now = 5_000
  rerender(<CountdownBar deadline={7_000} fullMs={7_000} now={() => now} />)
  expect(document.querySelector('.window-bar > span')).toBe(first)
  expect(drain().getPropertyValue('--ms')).toBe('7000ms')

  rerender(<CountdownBar deadline={12_000} fullMs={7_000} now={() => now} />)
  expect(document.querySelector('.window-bar > span')).not.toBe(first)
  expect(drain().getPropertyValue('--left')).toBe('1')
  expect(drain().getPropertyValue('--ms')).toBe('7000ms')
})

test('a countdown already over shows an empty bar', () => {
  render(<CountdownBar deadline={7_000} fullMs={7_000} now={() => 9_000} />)
  expect(drain().getPropertyValue('--left')).toBe('0')
  expect(drain().getPropertyValue('--ms')).toBe('0ms')
  expect(drain().getPropertyValue('--steps')).toBe('1')
})
