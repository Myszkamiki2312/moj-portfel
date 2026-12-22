'use client'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { PanelGroup, Panel, PanelResizeHandle } from 'react-resizable-panels'
import { clsx } from 'clsx'
import StatusBar from '@/components/ui/StatusBar'
import Ticker from '@/components/ui/Ticker'
import FunctionBar, { FN_KEYS } from '@/components/ui/FunctionBar'
import NewsTickerBar from '@/components/ui/NewsTickerBar'
import KeyboardShortcuts from '@/components/ui/KeyboardShortcuts'
import ErrorBoundary from '@/components/ui/ErrorBoundary'
import PWAControls from '@/components/pwa/PWAControls'

const Watchlist       = dynamic(() => import('@/components/watchlist/Watchlist'),      { ssr: false })
const CandlestickChart= dynamic(() => import('@/components/chart/CandlestickChart'),  { ssr: false })
const NewsPanel       = dynamic(() => import('@/components/news/NewsPanel'),            { ssr: false })
const EconomicCalendar= dynamic(() => import('@/components/calendar/EconomicCalendar'),{ ssr: false })
const PriceAlerts     = dynamic(() => import('@/components/alerts/PriceAlerts'),       { ssr: false })
const AIMarketSummary = dynamic(() => import('@/components/ai/AIMarketSummary'),       { ssr: false })
const MarketScreener  = dynamic(() => import('@/components/screener/MarketScreener'),  { ssr: false })
const MarketOverview  = dynamic(() => import('@/components/market/MarketOverview'),    { ssr: false })

const isDemo = process.env.NEXT_PUBLIC_DEMO_MODE === 'true'

const Handle = ({ direction = 'vertical' }: { direction?: 'vertical' | 'horizontal' }) => {
  const isVert = direction === 'vertical'
  return (
    <PanelResizeHandle
      className={clsx(
        'group relative flex items-center justify-center transition-colors shrink-0',
        'bg-[#0d0d0d] hover:bg-[#1a1a1a]',
        isVert ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'
      )}
    >
      {/* visible grip line */}
      <div className={clsx(
        'transition-colors rounded-full',
        isVert
          ? 'w-px h-8 group-hover:bg-[#00ff41] bg-[#2a2a2a]'
          : 'h-px w-8 group-hover:bg-[#00ff41] bg-[#2a2a2a]'
      )} />
      {/* dots indicator */}
      <div className={clsx(
        'absolute flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity',
        isVert ? 'flex-col' : 'flex-row'
      )}>
        {[0,1,2].map(i => (
          <div key={i} className="w-0.5 h-0.5 rounded-full bg-[#00ff41]" />
        ))}
      </div>
    </PanelResizeHandle>
  )
}

const PANEL_IDS: Record<string, string> = {
  'Watchlista': 'p-watchlista', 'Wykres': 'p-wykres',
  'Wiadomości': 'p-wiadomosci', 'Screener': 'p-screener',
  'Alerty': 'p-alerty', 'Kalendarz': 'p-kalendarz',
  'Podsumowanie': 'p-ai', 'Rynek Globalny': 'p-rynek',
}

const MaximizedPanel = createContext<string | null>(null)

// A maximized panel covers the panel area in place, so its state and chart survive.
const P = ({ children, label }: { children: React.ReactNode; label: string }) => {
  const id = PANEL_IDS[label] ?? `p-${label}`
  const maximized = useContext(MaximizedPanel) === id
  return (
    <div
      id={id}
      tabIndex={-1}
      className={clsx('overflow-hidden bg-[#080808] h-full scroll-mt-14 focus-visible:outline-none', maximized && 'absolute inset-0 z-40')}
    >
      <ErrorBoundary label={label}>{children}</ErrorBoundary>
    </div>
  )
}

function useCompactLayout() {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1199px)')
    const update = () => setCompact(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return compact
}

const COMPACT_NAV = [
  ['p-wykres', 'Wykres'],
  ['p-watchlista', 'Watchlista'],
  ['p-wiadomosci', 'News'],
  ['p-screener', 'Screener'],
  ['p-kalendarz', 'Kalendarz'],
  ['p-alerty', 'Alerty'],
]

function CompactDashboard({
  readableMode,
  onReadableModeToggle,
}: {
  readableMode: boolean
  onReadableModeToggle: () => void
}) {
  return (
    <main className="compact-dashboard flex-1 min-h-0 overflow-y-auto bg-[#080808]">
      <nav className="sticky top-0 z-30 grid grid-cols-3 sm:grid-cols-6 border-b border-[#1c1c1c] bg-black/95 backdrop-blur-sm">
        {COMPACT_NAV.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="px-2 py-2 text-center text-[10px] font-bold text-terminal-muted hover:text-[#ffaa00] focus-visible:text-[#ffaa00] border-r border-[#1c1c1c]"
          >
            {label.toUpperCase()}
          </a>
        ))}
      </nav>
      <div className="flex items-center justify-between gap-2 px-2 py-1 text-[9px] text-terminal-dim border-b border-[#1c1c1c]">
        <span>TRYB KOMPAKTOWY · panele przewijają się pionowo</span>
        <button
          type="button"
          onClick={onReadableModeToggle}
          className="border border-[#333] px-1.5 py-0.5 text-terminal-muted hover:border-[#ffaa00] hover:text-[#ffaa00]"
          aria-pressed={readableMode}
        >
          {readableMode ? 'TEKST A−' : 'TEKST A+'}
        </button>
        <PWAControls compact />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-2">
        <section className="h-[440px] md:col-span-2 scroll-mt-14">
          <P label="Wykres"><CandlestickChart /></P>
        </section>
        <section className="min-h-[430px] scroll-mt-14">
          <P label="Watchlista"><Watchlist /></P>
        </section>
        <section className="min-h-[430px] scroll-mt-14">
          <P label="Wiadomości"><NewsPanel /></P>
        </section>
        <section className="min-h-[390px]">
          <P label="Podsumowanie"><AIMarketSummary /></P>
        </section>
        <section className="min-h-[390px]">
          <P label="Rynek Globalny"><MarketOverview /></P>
        </section>
        <section className="min-h-[430px] md:col-span-2 scroll-mt-14">
          <P label="Screener"><MarketScreener /></P>
        </section>
        <section className="min-h-[430px] scroll-mt-14">
          <P label="Kalendarz"><EconomicCalendar /></P>
        </section>
        <section className="min-h-[430px] scroll-mt-14">
          <P label="Alerty"><PriceAlerts /></P>
        </section>
      </div>
    </main>
  )
}

export default function Home() {
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [readableMode, setReadableMode] = useState(true)
  const [maximizedPanel, setMaximizedPanel] = useState<string | null>(null)
  const compact = useCompactLayout()

  useEffect(() => {
    const enabled = window.localStorage.getItem('bloomberg-readable-mode') !== 'false'
    setReadableMode(enabled)
    document.documentElement.dataset.density = enabled ? 'comfortable' : 'compact'
  }, [])

  const toggleReadableMode = () => {
    setReadableMode(current => {
      const next = !current
      window.localStorage.setItem('bloomberg-readable-mode', String(next))
      document.documentElement.dataset.density = next ? 'comfortable' : 'compact'
      return next
    })
  }

  const togglePanel = (panelId: string) => {
    const panel = document.getElementById(panelId)
    if (compact) panel?.scrollIntoView({ block: 'start' })
    else setMaximizedPanel(current => current === panelId ? null : panelId)
    panel?.focus({ preventScroll: true })
  }

  const handleKey = (e: KeyboardEvent) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName)
    if (e.key === '?' && !typing) setShowShortcuts(shown => !shown)
    if (e.key === 'Escape') {
      if (showShortcuts) setShowShortcuts(false)
      else if (!typing) setMaximizedPanel(null)
    }
    const fn = FN_KEYS.find(item => item.key === e.key)
    if (fn) {
      e.preventDefault()
      if (!e.repeat) togglePanel(fn.panelId)
    }
  }
  const latestHandleKey = useRef(handleKey)
  useEffect(() => { latestHandleKey.current = handleKey })
  useEffect(() => {
    const handler = (e: KeyboardEvent) => latestHandleKey.current(e)
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  return (
    <>
      {showShortcuts && <KeyboardShortcuts onClose={() => setShowShortcuts(false)} />}

      <div className="flex flex-col h-screen overflow-hidden bg-[#080808]" style={{ height: '100dvh' }}>
        <StatusBar isDemo={isDemo} />
        <Ticker />

        {compact ? (
          <CompactDashboard readableMode={readableMode} onReadableModeToggle={toggleReadableMode} />
        ) : (
        <>
          {/* ── Outer vertical split: main ↕ bottom strip ── */}
          <MaximizedPanel.Provider value={maximizedPanel}>
          <div className="relative flex-1 min-h-0">
          <PanelGroup direction="vertical" id="outer-layout">

          {/* Main area */}
          <Panel defaultSize={72} minSize={40}>
            <PanelGroup direction="horizontal" className="h-full" id="main-layout">
              <Panel defaultSize={19} minSize={14} maxSize={32}>
                <P label="Watchlista"><Watchlist /></P>
              </Panel>
              <Handle direction="vertical" />
              <Panel defaultSize={62} minSize={36}>
                <PanelGroup direction="vertical" id="center-layout">
                  <Panel defaultSize={60} minSize={25}>
                    <P label="Wykres"><CandlestickChart /></P>
                  </Panel>
                  <Handle direction="horizontal" />
                  <Panel defaultSize={40} minSize={20}>
                    <PanelGroup direction="horizontal" id="bottom-center-layout">
                      <Panel defaultSize={50} minSize={25}>
                        <P label="Podsumowanie"><AIMarketSummary /></P>
                      </Panel>
                      <Handle direction="vertical" />
                      <Panel defaultSize={50} minSize={25}>
                        <P label="Rynek Globalny"><MarketOverview /></P>
                      </Panel>
                    </PanelGroup>
                  </Panel>
                </PanelGroup>
              </Panel>
              <Handle direction="vertical" />
              <Panel defaultSize={19} minSize={12} maxSize={35}>
                <P label="Wiadomości"><NewsPanel /></P>
              </Panel>
            </PanelGroup>
          </Panel>

          <Handle direction="horizontal" />

          {/* Bottom strip */}
          <Panel defaultSize={28} minSize={10} maxSize={55}>
            <PanelGroup direction="horizontal" className="h-full" id="bottom-layout">
              <Panel defaultSize={40} minSize={20}>
                <P label="Screener"><MarketScreener /></P>
              </Panel>
              <Handle direction="vertical" />
              <Panel defaultSize={35} minSize={20}>
                <P label="Kalendarz"><EconomicCalendar /></P>
              </Panel>
              <Handle direction="vertical" />
              <Panel defaultSize={25} minSize={15}>
                <P label="Alerty"><PriceAlerts /></P>
              </Panel>
            </PanelGroup>
          </Panel>

          </PanelGroup>
          </div>
          </MaximizedPanel.Provider>
        </>
        )}

        <NewsTickerBar />
        {!compact && (
          <FunctionBar
            activePanel={maximizedPanel}
            onPanelToggle={togglePanel}
            onHelpOpen={() => setShowShortcuts(true)}
            readableMode={readableMode}
            onReadableModeToggle={toggleReadableMode}
          />
        )}
      </div>
    </>
  )
}
