import { expect, test } from 'vitest'
import { POLL_ROOMS_MS } from '../join/usePolled.js'
import { CHAT_POLL_MS } from './liveChat.js'
import { HEARTBEAT_MS, POLL_MS, WINDOW_POLL_MS } from './liveRoom.js'

// The other tests count in these, and the browser tests cut them short, so either would pass at any
// length. A longer one leaves players behind; a shorter one uses up the free plan.
test('a browser asks the server this often', () => {
  expect({ HEARTBEAT_MS, POLL_MS, WINDOW_POLL_MS, CHAT_POLL_MS, POLL_ROOMS_MS }).toEqual({
    HEARTBEAT_MS: 5_000,
    POLL_MS: 15_000,
    WINDOW_POLL_MS: 1_200,
    CHAT_POLL_MS: 5_000,
    POLL_ROOMS_MS: 5_000,
  })
})
