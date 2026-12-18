import type { RoomView } from '../live/index.js'

type You = NonNullable<RoomView['you']>

// seatNames covers every seat from the start; people is the fallback for an older server reply.
export function namesOf(view: RoomView): Record<string, string> {
  const names: Record<string, string> = {}
  for (const person of view.room.people) names[person.id] = person.nickname
  return { ...names, ...view.room.seatNames }
}

export function watchText({ status }: You): string {
  if (status === 'watching') return 'You’re watching. You’ll get a seat if one frees up.'
  return 'A game is on. You’re in for the next one.'
}
