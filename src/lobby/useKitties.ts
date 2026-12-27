import { useRoom } from '../room/context.ts'
import { kittyErrorText } from './lobbyText.ts'
import { useHostChange } from './useHostChange.ts'

export interface KittyControls {
  pending: boolean
  error: string | null
  add(): Promise<void>
  remove(id: string): Promise<void>
  clearError(): void
}

export function useKitties(version: number): KittyControls {
  const { api } = useRoom()
  const { send, ...rest } = useHostChange(version, kittyErrorText)
  return {
    ...rest,
    add: () => send(api.addKitty),
    remove: (id) => send(() => api.removeKitty(id)),
  }
}
