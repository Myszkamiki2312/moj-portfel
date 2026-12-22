'use client'
import { clsx } from 'clsx'
import PWAControls from '@/components/pwa/PWAControls'

interface FnItem {
  key: string
  label: string
  panelId: string
}

export const FN_KEYS: FnItem[] = [
  { key: 'F1', label: 'WATCHLISTA', panelId: 'p-watchlista' },
  { key: 'F2', label: 'WYKRES',     panelId: 'p-wykres' },
  { key: 'F3', label: 'WIADOMOŚCI', panelId: 'p-wiadomosci' },
  { key: 'F4', label: 'SCREENER',   panelId: 'p-screener' },
  { key: 'F5', label: 'ALERTY',     panelId: 'p-alerty' },
  { key: 'F6', label: 'KALEND.',    panelId: 'p-kalendarz' },
  { key: 'F7', label: 'PODSUM.',    panelId: 'p-ai' },
  { key: 'F8', label: 'RYNEK',      panelId: 'p-rynek' },
]

export default function FunctionBar({
  activePanel,
  onPanelToggle,
  onHelpOpen,
  readableMode = false,
  onReadableModeToggle,
}: {
  activePanel: string | null
  onPanelToggle: (panelId: string) => void
  onHelpOpen?: () => void
  readableMode?: boolean
  onReadableModeToggle?: () => void
}) {
  return (
    <div
      className="flex items-center bg-black border-t border-[#1c1c1c] shrink-0 px-1"
      style={{ height: 22 }}
    >
      <div className="flex items-stretch divide-x divide-[#1c1c1c] h-full flex-1">
        {FN_KEYS.map(fn => (
          <button
            key={fn.key}
            type="button"
            onClick={() => onPanelToggle(fn.panelId)}
            aria-pressed={activePanel === fn.panelId}
            className={clsx(
              'flex items-center px-2 gap-1.5 active:bg-[#1a1a1a] cursor-pointer select-none transition-colors',
              activePanel === fn.panelId ? 'bg-[#0d1a0d] shadow-[inset_0_2px_0_#00ff41]' : 'hover:bg-[#0f0f0f]'
            )}
            title={`${fn.key}: ${activePanel === fn.panelId ? 'przywróć układ' : `powiększ panel ${fn.label}`}`}
          >
            <span className="fn-key">{fn.key}</span>
            <span className="fn-label">{fn.label}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-4 px-3 border-l border-[#1c1c1c] text-[10px] text-terminal-dim shrink-0">
        <span>ESC:ZAMKNIJ</span>
        <PWAControls />
        <button
          type="button"
          onClick={onReadableModeToggle}
          className="hover:text-[#ffaa00] transition-colors cursor-pointer"
          title={readableMode ? 'Włącz kompaktowy tekst' : 'Powiększ drobny tekst'}
          aria-pressed={readableMode}
        >
          {readableMode ? 'A−' : 'A+'}
        </button>
        <button
          onClick={onHelpOpen}
          className="flex items-center gap-1 hover:text-[#ffaa00] transition-colors cursor-pointer"
        >
          <span className="kbd">?</span>
          <span>SKRÓTY</span>
        </button>
        <span className="text-terminal-dim">v0.1.0</span>
      </div>
    </div>
  )
}
