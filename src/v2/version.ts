import { createContext, useContext } from 'react'

export type UiVersion = 'v1' | 'v2'

// Only ?ui=v2 turns the new look on; everyone else keeps the current one.
export function uiVersion(search: string): UiVersion {
  return new URLSearchParams(search).get('ui') === 'v2' ? 'v2' : 'v1'
}

export const UiContext = createContext<UiVersion>('v1')

export const useV2 = () => useContext(UiContext) === 'v2'
