import { act, renderHook } from '@testing-library/react'
import { usePolled } from './usePolled'

test('with nothing left to ask, the last answer is gone in the same render', async () => {
  const ask = async () => 'Heron’s room'
  const seen: (string | null)[] = []
  const { rerender } = renderHook(
    ({ on }: { on: boolean }) => {
      const { answer } = usePolled(on ? ask : null)
      seen.push(answer)
    },
    { initialProps: { on: true } },
  )
  await act(async () => {})
  expect(seen.at(-1)).toBe('Heron’s room')
  const before = seen.length
  rerender({ on: false })
  expect(new Set(seen.slice(before))).toEqual(new Set([null]))
  // Asked again, it starts over.
  const cleared = seen.length
  rerender({ on: true })
  expect(seen[cleared]).toBeNull()
  await act(async () => {})
})
