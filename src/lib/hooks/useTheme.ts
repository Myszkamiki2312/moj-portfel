import { useSyncExternalStore } from 'react'

type Theme = 'light' | 'dark'

const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const current = (): Theme => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'

/** The document's data-theme attribute is the source of truth; the layout script sets it first. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore<Theme>(subscribe, current, () => 'light')
  const toggle = () => {
    const next = current() === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('theme', next) } catch { /* Private mode: the choice lasts until reload. */ }
    listeners.forEach(listener => listener())
  }
  return [theme, toggle]
}
