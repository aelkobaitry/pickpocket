import { useCallback, useState } from 'react'

// A path of its own: vercel.json answers it with the game's page.
const LINK = /^\/r\/([^/]+)\/?$/

export function linkedCode(pathname: string): string | null {
  const found = LINK.exec(pathname)?.[1]
  if (!found) return null
  try {
    return decodeURIComponent(found).trim().toUpperCase()
  } catch {
    return found
  }
}

// On the site this page is on, so the test site gives links to itself.
export function roomLink(code: string): string {
  return `${window.location.origin}/r/${code}`
}

export interface OpenedLink {
  // The room the page was opened for, until that is settled.
  code: string | null
  // Puts the address back, so a reload opens your room and leaving it doesn't invite you again.
  settle(): void
}

export function useOpenedLink(): OpenedLink {
  const [code, setCode] = useState(() => linkedCode(window.location.pathname))
  const settle = useCallback(() => {
    window.history.replaceState(null, '', '/')
    setCode(null)
  }, [])
  return { code, settle }
}
