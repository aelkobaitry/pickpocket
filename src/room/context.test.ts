import { expect, test } from 'vitest'
import { ApiError } from '../live/index.js'
import { troubleOf } from './context.ts'

test.each([
  [null, null],
  [new ApiError(401, 'unknown-token'), null],
  [new ApiError(403, 'removed'), null],
  [new ApiError(503, 'busy'), 'busy'],
  [new ApiError(500, 'server-error'), 'down'],
  [new TypeError('offline'), 'down'],
])('%o shows as %s', (error, trouble) => {
  expect(troubleOf(error)).toBe(trouble)
})
