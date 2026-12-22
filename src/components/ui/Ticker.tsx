'use client'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { formatPrice, formatPercent } from '@/lib/utils/formatters'
import { displayWatchlistPrices, fetchWatchlistPrices, type WatchlistPricesError, watchlistPricesKey, watchlistPricesWarning } from '@/lib/utils/watchlistPrices'
import type { AssetPrice } from '@/types'
import { useStore } from '@/lib/store/useStore'

export default function Ticker() {
  const watchlist = useStore(s => s.watchlist)

  const { data, error, isLoading } = useSWR<AssetPrice[], WatchlistPricesError>(
    watchlistPricesKey(watchlist),
    fetchWatchlistPrices,
    { refreshInterval: 30000, revalidateOnFocus: false, keepPreviousData: true }
  )
  const prices = displayWatchlistPrices(data, error)
  const pricesWarning = watchlistPricesWarning(error)

  if (!prices.length) return (
    <div role="status" className="bg-black border-b border-[#1c1c1c] shrink-0 flex items-center px-3 text-[10px] text-terminal-dim" style={{ height: 22 }}>
      {pricesWarning ? <span className="text-[#ff0040]">⚠ {pricesWarning}</span> : isLoading ? (
        <><span className="blink text-[#00ff41] mr-2">█</span> Wczytywanie danych rynkowych...</>
      ) : 'Brak notowań'}
    </div>
  )

  // Duplicate for seamless loop
  const items = [...prices, ...prices]
  // Scale animation speed: ~4s per item so each symbol stays visible long enough
  const animDuration = `${Math.max(prices.length * 4, 20)}s`

  return (
    <div
      className="bg-black border-b border-[#1c1c1c] shrink-0 flex items-center overflow-hidden"
      style={{ height: 22 }}
    >
      {pricesWarning && <span role="status" className="shrink-0 px-3 text-[9px] text-[#ffaa00]">⚠ {pricesWarning}</span>}
      <div className="relative h-full min-w-0 flex-1 overflow-hidden">
        {/* Fade edges */}
        <div className="absolute left-0 top-0 bottom-0 w-8 z-10 pointer-events-none"
             style={{ background: 'linear-gradient(to right, #080808, transparent)' }} />
        <div className="absolute right-0 top-0 bottom-0 w-8 z-10 pointer-events-none"
             style={{ background: 'linear-gradient(to left, #080808, transparent)' }} />

      <div className="ticker-inner h-full items-center gap-0 text-[10px]" style={{ animationDuration: animDuration }}>
        {items.map((p, i) => (
          <span key={`${p.symbol}-${i}`} className="flex items-center shrink-0">
            <span
              className="px-3 border-r border-[#1c1c1c] flex items-center gap-2"
              title={`${p.source ?? 'Nieznane źródło'} · ${p.quality === 'demo' ? 'DEMO' : p.quality === 'delayed' ? 'OPÓŹNIONE' : 'LIVE'} · ${new Date(p.lastUpdated).toLocaleTimeString('pl-PL')}`}
            >
              <span className={clsx(
                'font-bold text-[9px] border px-0.5',
                p.type === 'crypto' ? 'text-[#00cccc] border-[#00cccc]' : 'text-[#0099ff] border-[#0099ff]'
              )}>
                {p.type === 'crypto' ? 'C' : 'S'}
              </span>
              <span className="font-bold text-[#ffaa00]">{p.symbol}</span>
              <span className="num text-[#c8c8c8]">{formatPrice(p.price)} <span className="text-[9px] text-terminal-dim">{p.currency}</span></span>
              <span className={clsx('num font-bold', p.changePercent24h >= 0 ? 'text-[#00ff41]' : 'text-[#ff0040]')}>
                {p.changePercent24h >= 0 ? '▲' : '▼'} {Math.abs(p.changePercent24h).toFixed(2)}%
              </span>
            </span>
          </span>
        ))}
      </div>
      </div>
    </div>
  )
}
