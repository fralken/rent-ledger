// Addresses after the #, because GitHub Pages serves a single page.
import { useSyncExternalStore } from 'react'

export interface Route {
  /** '/immobili/3' gives ['immobili', '3'] */
  path: string[]
  query: URLSearchParams
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?')
  return { path: path.split('/').filter(Boolean), query: new URLSearchParams(query) }
}

export function useRoute(): Route {
  return parseRoute(useSyncExternalStore(subscribe, () => location.hash))
}

/** `replace` takes the place of the current page: going back skips it. */
export function navigate(to: string, { replace = false } = {}): void {
  if (replace) location.replace(`#${to}`)
  else location.hash = to
}
