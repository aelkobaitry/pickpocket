import { ApiError } from '../live/index.js'

export function sayErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'too-fast') return 'You’re writing too fast. Wait a few seconds.'
    if (error.code === 'bad-message') return 'That message can’t be sent.'
    if (error.status === 401 || error.status === 403) return 'You’re not in this room any more.'
    if (error.status === 503) return 'The table is busy. Send it again in a moment.'
    return 'Something went wrong at the table. Send it again.'
  }
  return 'Couldn’t send: the table can’t be reached. Check your connection and try again.'
}
