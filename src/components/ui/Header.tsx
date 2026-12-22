'use client'
import PWAControls from '@/components/pwa/PWAControls'
import { useStore } from '@/lib/store/useStore'
import { useTheme } from '@/lib/hooks/useTheme'
import SymbolSearch from './SymbolSearch'

export default function Header() {
  const [theme, toggleTheme] = useTheme()
  const setSelectedSymbol = useStore(state => state.setSelectedSymbol)
  const label = theme === 'dark' ? 'Włącz jasny motyw' : 'Włącz ciemny motyw'

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-page">
      <div className="mx-auto flex max-w-[1240px] items-center gap-3 px-4 py-3 sm:gap-6">
        <span className="shrink-0 text-lg font-semibold tracking-tight">
          Mój <span className="font-normal text-muted">Portfel</span>
        </span>
        <div className="mx-auto w-full max-w-xl"><SymbolSearch onSelect={item => setSelectedSymbol(item.symbol, item.type)} /></div>
        <PWAControls />
        <button type="button" onClick={toggleTheme} aria-label={label} title={label} className="shrink-0 rounded-full p-2 text-muted transition-colors hover:bg-hover">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {theme === 'dark'
              ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
              : <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />}
          </svg>
        </button>
      </div>
    </header>
  )
}
