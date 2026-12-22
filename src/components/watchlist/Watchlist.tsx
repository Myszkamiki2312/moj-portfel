'use client'
import { useState, useRef, useEffect, useMemo } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { useStore } from '@/lib/store/useStore'
import { formatCurrency, formatPrice, formatVolume } from '@/lib/utils/formatters'
import { displayWatchlistPrices, fetchWatchlistPrices, type WatchlistPricesError, watchlistPricesKey, watchlistPricesWarning } from '@/lib/utils/watchlistPrices'
import {
  buildFxRates,
  convertMoney,
  convertPlnToBase,
  isQuoteCurrency,
  PORTFOLIO_CURRENCIES,
  type FxRatesToPln,
} from '@/lib/utils/currency'
import type { AssetPrice, MarketIndex, PortfolioCurrency, WatchlistEntry } from '@/types'
import TerminalCard from '@/components/ui/TerminalCard'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import PortfolioDataTools from './PortfolioDataTools'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

interface PositionMetrics {
  value: number
  cost: number
  pnl: number
  pnlPct: number
  estimatedPurchaseFx: boolean
}

function isPositiveFinite(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0
}

function hasPosition(entry: WatchlistEntry): entry is WatchlistEntry & { quantity: number; avgPrice: number } {
  return isPositiveFinite(entry.quantity) && isPositiveFinite(entry.avgPrice)
}

function isUsableQuote(quote: AssetPrice | undefined): quote is AssetPrice {
  return !!quote && quote.quality !== 'demo' && isPositiveFinite(quote.price)
}

function calculatePosition(
  entry: WatchlistEntry,
  price: AssetPrice | undefined,
  baseCurrency: PortfolioCurrency,
  fxRates: FxRatesToPln
): PositionMetrics | null {
  if (!isUsableQuote(price) || !hasPosition(entry) || !isQuoteCurrency(price.currency)) return null
  const currentFxToPln = fxRates[price.currency]
  const baseFxToPln = fxRates[baseCurrency]
  if (!currentFxToPln || !baseFxToPln) return null

  const storedPurchaseFx = isPositiveFinite(entry.purchaseFxRateToPln) ? entry.purchaseFxRateToPln : undefined
  const purchaseFxToPln = price.currency === 'PLN' ? 1 : storedPurchaseFx ?? currentFxToPln
  const valuePln = price.price * entry.quantity * currentFxToPln
  const costPln = entry.avgPrice * entry.quantity * purchaseFxToPln
  const value = convertPlnToBase(valuePln, baseCurrency, fxRates)
  const cost = convertPlnToBase(costPln, baseCurrency, fxRates)
  if (value == null || cost == null) return null

  return {
    value,
    cost,
    pnl: value - cost,
    pnlPct: costPln > 0 ? ((valuePln - costPln) / costPln) * 100 : 0,
    estimatedPurchaseFx: price.currency !== 'PLN' && storedPurchaseFx === undefined,
  }
}

export default function Watchlist() {
  const {
    watchlist,
    selectedSymbol,
    setSelectedSymbol,
    removeFromWatchlist,
    checkAlerts,
    alerts,
    baseCurrency,
    setBaseCurrency,
  } = useStore()

  const prevPrices = useRef<Record<string, number>>({})
  const [flashMap, setFlashMap] = useState<Record<string, 'up' | 'down' | null>>({})
  const flashTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [editingSymbol, setEditingSymbol] = useState<string | null>(null)

  useEffect(() => () => { if (flashTimeout.current) clearTimeout(flashTimeout.current) }, [])

  const { data: quotes, isLoading: pricesLoading, error: pricesError } = useSWR<AssetPrice[], WatchlistPricesError>(
    watchlistPricesKey(watchlist),
    fetchWatchlistPrices,
    {
      refreshInterval: 30000,
      revalidateOnFocus: false,
      // Adding or removing a symbol changes the key; keep the other rows meanwhile.
      keepPreviousData: true,
    }
  )
  const prices = useMemo(() => displayWatchlistPrices(quotes, pricesError), [quotes, pricesError])
  const pricesWarning = watchlistPricesWarning(pricesError)

  useEffect(() => {
    if (!prices.length) return
    const newFlash: Record<string, 'up' | 'down' | null> = {}
    for (const quote of prices) {
      const prev = prevPrices.current[quote.symbol]
      if (prev !== undefined) newFlash[quote.symbol] = quote.price > prev ? 'up' : quote.price < prev ? 'down' : null
      prevPrices.current[quote.symbol] = quote.price
    }
    setFlashMap(newFlash)
    if (flashTimeout.current) clearTimeout(flashTimeout.current)
    flashTimeout.current = setTimeout(() => setFlashMap({}), 800)
  }, [prices])

  useEffect(() => {
    // Display may include old quotes from a failed batch; alerts use the latest request only.
    const refreshedQuotes = pricesError ? pricesError.quotes : quotes
    if (!refreshedQuotes?.length || !alerts.some(alert => alert.active)) return
    const observed = refreshedQuotes.filter(isUsableQuote)
    checkAlerts(
      Object.fromEntries(observed.map(quote => [quote.symbol, quote.price])),
      Object.fromEntries(observed.map(quote => [quote.symbol, quote.currency]))
    )
  }, [quotes, pricesError, alerts, checkAlerts])
  const { data: indices = [] } = useSWR<MarketIndex[]>('/api/indices', fetcher, {
    refreshInterval: 60000,
    revalidateOnFocus: false,
  })

  const priceMap = Object.fromEntries(prices.map(p => [p.symbol, p]))
  const currencies = Object.fromEntries(prices.map(price => [price.symbol, price.currency]))
  const fxRates = buildFxRates(indices)
  const hasDemoPrices = prices.some(price => price.quality === 'demo')
  const hasDelayedPrices = prices.some(price => price.quality === 'delayed')
  const qualityBadge = prices.length === 0
    ? pricesLoading && !pricesError ? 'ŁADOWANIE' : 'BRAK CEN'
    : hasDemoPrices ? 'CZĘŚĆ DEMO' : hasDelayedPrices ? 'OPÓŹN.' : 'LIVE'
  const qualityColor = prices.length === 0 ? pricesError ? 'red' : 'muted' : hasDemoPrices || hasDelayedPrices ? 'amber' : 'green'
  // Rows quote in different currencies; compare turnover in the base one.
  const turnoverInBase = (quote: AssetPrice) =>
    isQuoteCurrency(quote.currency) ? convertMoney(quote.turnover24h, quote.currency, baseCurrency, fxRates) : null
  const maxTurnover = Math.max(...prices.map(quote => turnoverInBase(quote) ?? 0), 1)

  // Portfolio totals — wait for all position prices before computing P&L
  // (avoids showing large fake loss while prices are still loading)
  const portfolioEntries = watchlist.filter(hasPosition)
  const portfolioMetrics = portfolioEntries.map(entry => calculatePosition(entry, priceMap[entry.symbol], baseCurrency, fxRates))
  const hasMissingPortfolioQuote = portfolioEntries.some(entry => !isUsableQuote(priceMap[entry.symbol]))
  const portfolioPricesLoaded = portfolioEntries.length > 0 && portfolioMetrics.every(metric => metric !== null)
  const validMetrics = portfolioMetrics.filter((metric): metric is PositionMetrics => metric !== null)
  const totalValue = validMetrics.reduce((sum, metric) => sum + metric.value, 0)
  const totalCost = validMetrics.reduce((sum, metric) => sum + metric.cost, 0)
  const totalPnl    = totalValue - totalCost
  const totalPnlPct = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0
  const hasPortfolio = portfolioEntries.length > 0
  const usesEstimatedPurchaseFx = validMetrics.some(metric => metric.estimatedPurchaseFx)
  const fxIndices = indices.filter(index => index.quality !== 'demo' && ['USDPLN', 'EURPLN', 'GBPPLN'].includes(index.symbol))
  const fxDetails = fxIndices.map(index => `${index.name}: ${index.source}`).join('\n')

  return (
    <TerminalCard
      title="Watchlista"
      badge={qualityBadge}
      badgeColor={qualityColor}
      className="h-full"
    >
      {pricesWarning && (
        <div role="status" className={clsx('px-2 py-1 text-[9px]', prices.length ? 'text-[#ffaa00]' : 'text-[#ff0040]')}>
          ⚠ {pricesWarning}
        </div>
      )}
      {(pricesLoading && !pricesError && prices.length === 0) ? <SkeletonBlock rows={8} cols={3} /> : (
      <>
      {/* Column headers */}
      <div className="grid border-b border-[#1c1c1c] px-2 py-1 text-[9px] text-terminal-dim uppercase tracking-widest bg-[#050505]"
           style={{ gridTemplateColumns: 'minmax(0,1fr) 96px 58px' }}>
        <span>Symbol</span>
        <div className="flex items-center justify-end gap-0.5" role="group" aria-label="Waluta portfela">
          {PORTFOLIO_CURRENCIES.map(currency => (
            <button
              key={currency}
              type="button"
              onClick={() => setBaseCurrency(currency)}
              className={clsx(
                'px-1 py-px text-[8px] border transition-colors',
                currency === baseCurrency
                  ? 'border-[#00cccc] text-[#00cccc]'
                  : 'border-[#222] text-terminal-dim hover:text-terminal-text'
              )}
              aria-pressed={currency === baseCurrency}
              title={`Przelicz portfel na ${currency}`}
            >
              {currency}
            </button>
          ))}
        </div>
        <span className="text-right">24h%</span>
      </div>

      <div className="flex flex-col">
        {watchlist.map(entry => {
          const p = priceMap[entry.symbol]
          const isSelected = selectedSymbol === entry.symbol
          const flash = flashMap[entry.symbol]
          const turnover = p ? turnoverInBase(p) : null
          const turnoverPct = ((turnover ?? 0) / maxTurnover) * 100
          const hasPos = hasPosition(entry)
          const position = hasPos ? calculatePosition(entry, p, baseCurrency, fxRates) : null

          // Convert the displayed price into the selected base currency --
          // falls back to the native price/currency if conversion isn't
          // possible (unsupported currency or missing FX rate).
          const convertedPrice = p && isPositiveFinite(p.price) && isQuoteCurrency(p.currency)
            ? convertMoney(p.price, p.currency, baseCurrency, fxRates)
            : null
          const displayCurrency = convertedPrice != null ? baseCurrency : p?.currency

          return (
            <div key={entry.symbol}>
              <div
                onClick={() => {
                  setSelectedSymbol(entry.symbol, entry.type)
                  // Close editor if another row is clicked
                  if (editingSymbol && editingSymbol !== entry.symbol) setEditingSymbol(null)
                }}
                className={clsx(
                  'grid px-2 py-1 cursor-pointer border-b border-[#111] text-[11px] transition-colors group relative',
                  flash === 'up' ? 'flash-up' : flash === 'down' ? 'flash-down' : '',
                  isSelected ? 'bg-[#0d1a0d] shadow-[inset_2px_0_0_#00ff41]' : 'hover:bg-[#0f0f0f]',
                )}
                style={{ gridTemplateColumns: 'minmax(0,1fr) 96px 58px' }}
              >
                {/* Symbol + type badge */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={clsx(
                    'text-[8px] font-bold border px-0.5 shrink-0',
                    entry.type === 'crypto' ? 'text-[#00aaaa] border-[#005555]' : 'text-[#0099ff] border-[#003366]'
                  )}>
                    {entry.type === 'crypto' ? 'C' : 'S'}
                  </span>
                  <div className="min-w-0">
                    <div className="font-bold text-[#ffaa00] truncate">{entry.symbol}</div>
                    <div className="text-[9px] text-terminal-dim truncate">
                      {entry.name !== entry.symbol ? entry.name : p?.name.split(' / ')[0] ?? entry.name}
                      {displayCurrency && displayCurrency !== baseCurrency ? ` · ${displayCurrency}` : ''}
                    </div>
                  </div>
                </div>

                {/* Price */}
                <div className="text-right">
                  <div className={clsx('num font-bold', flash === 'up' ? 'text-[#00ff41]' : flash === 'down' ? 'text-[#ff0040]' : 'text-[#c8c8c8]')}>
                    {convertedPrice != null ? formatPrice(convertedPrice) : p && isPositiveFinite(p.price) ? formatPrice(p.price) : '—'}
                  </div>
                  {position ? (
                    <div className={clsx('text-[9px] num font-bold', position.pnl >= 0 ? 'text-[#00ff41]' : 'text-[#ff0040]')}>
                      {position.pnl >= 0 ? '+' : ''}{formatCurrency(position.pnl, baseCurrency)}
                    </div>
                  ) : p ? (
                    <div className="text-[9px] text-terminal-dim num" title={`Obrót${turnover == null ? ` (${p.currency})` : ` (${baseCurrency})`}`}>{formatVolume(turnover ?? p.turnover24h)}</div>
                  ) : null}
                </div>

                {/* Change % / P&L% + actions */}
                <div className="text-right flex flex-col items-end gap-0.5">
                  {position ? (
                    <span className={clsx('num font-bold', position.pnlPct >= 0 ? 'text-[#00ff41]' : 'text-[#ff0040]')}>
                      {position.pnlPct >= 0 ? '+' : ''}{position.pnlPct.toFixed(1)}%
                    </span>
                  ) : hasPos ? (
                    <span className="text-terminal-dim" title="Brak pełnej wyceny pozycji">—</span>
                  ) : (
                    <span className={clsx('num font-bold', p && p.changePercent24h >= 0 ? 'text-[#00ff41]' : 'text-[#ff0040]')}>
                      {p ? `${p.changePercent24h >= 0 ? '+' : ''}${p.changePercent24h.toFixed(2)}%` : '—'}
                    </span>
                  )}
                  <div className="flex gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                    <button
                      onClick={e => { e.stopPropagation(); setEditingSymbol(s => s === entry.symbol ? null : entry.symbol) }}
                      title="Ustaw pozycję"
                      aria-label={`Ustaw pozycję ${entry.symbol}`}
                      className="text-[10px] text-terminal-dim hover:text-[#ffaa00] transition-colors leading-none px-0.5"
                    >
                      ✎
                    </button>
                    <button
                      onClick={e => { e.stopPropagation(); removeFromWatchlist(entry.symbol) }}
                      title={`Usuń ${entry.symbol}`}
                      aria-label={`Usuń ${entry.symbol}`}
                      className="text-[10px] text-terminal-dim hover:text-[#ff0040] transition-colors leading-none px-0.5"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </div>

              {/* Volume bar */}
              {p && (
                <div className="bar-track mx-2 mb-px">
                  <div
                    className={p.changePercent24h >= 0 ? 'bar-fill-pos' : 'bar-fill-neg'}
                    style={{ width: `${turnoverPct}%` }}
                  />
                </div>
              )}

              {/* Inline position editor */}
              {editingSymbol === entry.symbol && (
                <PositionEditor
                  entry={entry}
                  quote={p}
                  baseCurrency={baseCurrency}
                  fxRates={fxRates}
                  onClose={() => setEditingSymbol(null)}
                />
              )}
            </div>
          )
        })}

        <AddSymbol />
      </div>

      {/* Portfolio summary — only shown once all prices loaded to avoid fake P&L on mount */}
      {hasPortfolio && totalCost > 0 && portfolioPricesLoaded && (
        <div className="border-t border-[#1c1c1c] px-2 py-2 bg-[#050505] mt-auto">
          <div className="flex items-center justify-between text-[10px] mb-1">
            <span className="text-terminal-dim uppercase tracking-widest text-[9px]">Portfel</span>
            <span className="num text-[#c8c8c8] font-bold">{formatCurrency(totalValue, baseCurrency)}</span>
          </div>
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-terminal-dim">Koszt: <span className="text-terminal-muted num">{formatCurrency(totalCost, baseCurrency)}</span></span>
            <span className={clsx('num font-bold', totalPnl >= 0 ? 'text-[#00ff41]' : 'text-[#ff0040]')}>
              {totalPnl >= 0 ? '+' : ''}{formatCurrency(totalPnl, baseCurrency)} ({totalPnlPct >= 0 ? '+' : ''}{totalPnlPct.toFixed(2)}%)
            </span>
          </div>
          {usesEstimatedPurchaseFx && (
            <div className="text-[8px] text-[#ffaa00] mt-1" title="Otwórz edycję pozycji i wpisz historyczny kurs waluty do PLN">
              ⚠ Stare pozycje bez kursu zakupu używają bieżącego FX
            </div>
          )}
          {fxIndices.length > 0 && (
            <div
              className="text-[8px] mt-1 num text-terminal-dim"
              title={fxDetails}
            >
              FX: {fxRates.USD ? `USD/PLN ${fxRates.USD.toFixed(4)}` : 'USD/PLN —'}
              {' · '}
              {fxRates.EUR ? `EUR/PLN ${fxRates.EUR.toFixed(4)}` : 'EUR/PLN —'}
              {fxRates.GBP ? ` · GBP/PLN ${fxRates.GBP.toFixed(4)}` : ''}
            </div>
          )}
          <div className="bar-track mt-1">
            <div
              className={totalPnl >= 0 ? 'bar-fill-pos' : 'bar-fill-neg'}
              style={{ width: `${Math.min(Math.abs(totalPnlPct) * 2, 100)}%` }}
            />
          </div>
        </div>
      )}
      {hasPortfolio && !portfolioPricesLoaded && !pricesLoading && (
        <div role="status" className="border-t border-[#1c1c1c] px-2 py-1 text-[9px] text-[#ffaa00] bg-[#050505]">
          {hasMissingPortfolioQuote
            ? 'Brak pełnej wyceny portfela. Oczekiwanie na rzeczywiste kursy pozycji.'
            : 'Brak pełnej wyceny portfela. Brakuje kursu FX lub obsługi waluty notowania.'}
        </div>
      )}
      <PortfolioDataTools currencies={currencies} />
      </>
      )}
    </TerminalCard>
  )
}

function PositionEditor({
  entry,
  quote,
  baseCurrency,
  fxRates,
  onClose,
}: {
  entry: WatchlistEntry
  quote?: AssetPrice
  baseCurrency: PortfolioCurrency
  fxRates: FxRatesToPln
  onClose: () => void
}) {
  const updateWatchlistEntry = useStore(s => s.updateWatchlistEntry)
  const [qty, setQty] = useState(entry.quantity?.toString() ?? '')
  const [avg, setAvg] = useState(
    isPositiveFinite(entry.avgPrice) ? entry.avgPrice.toString() : isUsableQuote(quote) ? quote.price.toString() : ''
  )
  const [purchaseFx, setPurchaseFx] = useState<string | undefined>(
    isPositiveFinite(entry.purchaseFxRateToPln) ? entry.purchaseFxRateToPln.toString() : undefined
  )
  const [error, setError] = useState<string | null>(null)
  const quoteCurrency = quote?.currency
  const currentFxToPln = isQuoteCurrency(quoteCurrency) ? fxRates[quoteCurrency] : undefined
  const enteredPurchaseFx = purchaseFx ?? currentFxToPln?.toString() ?? ''
  const quantity = parseFloat(qty)
  const avgPrice = parseFloat(avg)
  const purchaseFxRateToPln = quoteCurrency === 'PLN' ? 1 : parseFloat(enteredPurchaseFx)
  const preview = isPositiveFinite(purchaseFxRateToPln)
    ? calculatePosition({ ...entry, quantity, avgPrice, purchaseFxRateToPln }, quote, baseCurrency, fxRates)
    : null

  const handleSave = () => {
    if (!Number.isFinite(quantity) || quantity < 0) {
      setError('Podaj prawidłową ilość.')
      return
    }
    if (!isPositiveFinite(avgPrice)) {
      setError('Podaj dodatnią cenę zakupu.')
      return
    }
    if (!isPositiveFinite(purchaseFxRateToPln)) {
      setError('Podaj dodatni kurs zakupu do PLN.')
      return
    }
    updateWatchlistEntry(entry.symbol, { quantity, avgPrice, purchaseFxRateToPln })
    onClose()
  }

  const handleClear = () => {
    updateWatchlistEntry(entry.symbol, { quantity: 0, avgPrice: 0, purchaseFxRateToPln: 0 })
    onClose()
  }

  return (
    <div className="mx-2 mb-1 border border-[#1c1c1c] bg-[#050505] p-2 flex flex-col gap-1.5">
      <div className="text-[9px] text-[#ffaa00] uppercase tracking-widest">
        Pozycja — {entry.symbol}
      </div>
      <div className="flex gap-1.5">
        <div className="flex-1">
          <div className="text-[9px] text-terminal-dim mb-0.5">Ilość</div>
          <input
            value={qty}
            onChange={e => { setQty(e.target.value); setError(null) }}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            type="number"
            aria-label="Ilość"
            min="0"
            step="any"
            placeholder="0"
            className="w-full bg-black border border-[#2a2a2a] focus:border-[#ffaa00] px-1.5 py-0.5 text-[10px] text-[#c8c8c8] outline-none"
            autoFocus
          />
        </div>
        <div className="flex-1">
          <div className="text-[9px] text-terminal-dim mb-0.5">Śr. cena{quoteCurrency ? ` (${quoteCurrency})` : ''}</div>
          <input
            value={avg}
            onChange={e => { setAvg(e.target.value); setError(null) }}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            type="number"
            aria-label={quoteCurrency ? `Śr. cena (${quoteCurrency})` : 'Śr. cena'}
            min="0"
            step="any"
            placeholder="0"
            className="w-full bg-black border border-[#2a2a2a] focus:border-[#ffaa00] px-1.5 py-0.5 text-[10px] text-[#c8c8c8] outline-none"
          />
        </div>
      </div>
      {quoteCurrency !== 'PLN' && (
        <div>
          <div className="text-[9px] text-terminal-dim mb-0.5">
            {quoteCurrency ? `Kurs ${quoteCurrency}/PLN przy zakupie` : 'Kurs waluty notowania do PLN przy zakupie'}
          </div>
          <input
            value={enteredPurchaseFx}
            onChange={event => { setPurchaseFx(event.target.value); setError(null) }}
            onKeyDown={event => event.key === 'Enter' && handleSave()}
            type="number"
            aria-label="Kurs zakupu do PLN"
            min="0"
            step="any"
            placeholder="0"
            className="w-full bg-black border border-[#2a2a2a] focus:border-[#00cccc] px-1.5 py-0.5 text-[10px] text-[#c8c8c8] outline-none"
          />
          <div className="text-[8px] text-terminal-dim mt-0.5">
            Bieżący: {currentFxToPln?.toFixed(quoteCurrency === 'GBX' ? 6 : 4) ?? '—'} PLN
            {quoteCurrency === 'GBX' ? ' za 1 pens' : ''}
          </div>
        </div>
      )}
      {quoteCurrency && !isQuoteCurrency(quoteCurrency) && (
        <div className="text-[9px] text-[#ffaa00]">Wycena w walucie {quoteCurrency} jest niedostępna.</div>
      )}
      {error && <div role="alert" className="text-[9px] text-[#ffaa00]">{error}</div>}
      {preview && (
        <div className="text-[9px] text-terminal-dim">
          Wartość:{' '}
          <span className="text-[#c8c8c8] num">{formatCurrency(preview.value, baseCurrency)}</span>
          {' · '}
          P&L:{' '}
          <span className={clsx(
            'num font-bold',
            preview.pnl >= 0 ? 'text-[#00ff41]' : 'text-[#ff0040]'
          )}>
            {formatCurrency(preview.pnl, baseCurrency)}
          </span>
        </div>
      )}
      <div className="flex gap-1">
        <button onClick={handleSave} className="flex-1 py-0.5 text-[10px] border border-[#ffaa00] text-[#ffaa00] hover:bg-[#ffaa00] hover:text-black transition-colors">
          ZAPISZ
        </button>
        <button onClick={handleClear} className="py-0.5 px-2 text-[10px] border border-[#333] text-terminal-dim hover:border-[#ff0040] hover:text-[#ff0040] transition-colors">
          WYCZYŚĆ
        </button>
        <button onClick={onClose} className="py-0.5 px-2 text-[10px] border border-[#222] text-terminal-dim hover:border-[#555] transition-colors">
          ✕
        </button>
      </div>
    </div>
  )
}

function AddSymbol() {
  const { addToWatchlist, watchlist } = useStore(s => ({ addToWatchlist: s.addToWatchlist, watchlist: s.watchlist }))
  const [open, setOpen] = useState(false)
  const [symbol, setSymbol] = useState('')
  const [type, setType] = useState<'stock' | 'crypto'>('stock')
  const [error, setError] = useState<string | null>(null)

  const handleAdd = () => {
    // Sanitize: only A-Z 0-9 . - (same rules as the prices API)
    const upper = symbol.trim().replace(/[^A-Z0-9.\-]/gi, '').toUpperCase().slice(0, 12)
    if (!upper) return
    if (watchlist.some(w => w.symbol === upper)) {
      setError(`${upper} już na liście`)
      return
    }
    addToWatchlist({ symbol: upper, name: upper, type })
    setSymbol('')
    setOpen(false)
    setError(null)
  }

  if (!open) return (
    <button
      onClick={() => setOpen(true)}
      className="mx-2 my-1.5 border border-dashed border-[#222] text-terminal-dim text-[10px] py-1 hover:border-[#00ff41] hover:text-[#00ff41] transition-colors tracking-wider"
    >
      + DODAJ SYMBOL
    </button>
  )

  return (
    <div className="m-2 border border-[#1c1c1c] p-2 flex flex-col gap-1.5 bg-[#050505]">
      <input
        value={symbol}
        onChange={e => { setSymbol(e.target.value); setError(null) }}
        onKeyDown={e => e.key === 'Enter' && handleAdd()}
        placeholder="Symbol (AAPL, BTC…)"
        className={clsx(
          'bg-black border px-2 py-1 text-[11px] text-[#c8c8c8] outline-none w-full',
          error ? 'border-[#ff0040]' : 'border-[#2a2a2a] focus:border-[#00ff41]'
        )}
        autoFocus
      />
      {error && (
        <div className="text-[10px] text-[#ff0040] flex items-center gap-1">
          <span>✕</span> {error}
        </div>
      )}
      <div className="flex gap-1">
        {(['stock', 'crypto'] as const).map(t => (
          <button key={t} onClick={() => setType(t)}
            className={clsx('flex-1 py-0.5 text-[10px] border transition-colors',
              type === t
                ? t === 'stock' ? 'border-[#0077cc] text-[#0099ff]' : 'border-[#00aaaa] text-[#00aaaa]'
                : 'border-[#222] text-terminal-dim'
            )}>
            {t === 'stock' ? 'AKCJA' : 'KRYPTO'}
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        <button onClick={handleAdd} className="flex-1 py-0.5 text-[10px] border border-[#00ff41] text-[#00ff41] hover:bg-[#00ff41] hover:text-black transition-colors">DODAJ</button>
        <button onClick={() => { setOpen(false); setError(null) }} className="flex-1 py-0.5 text-[10px] border border-[#222] text-terminal-dim hover:border-[#ff0040] hover:text-[#ff0040] transition-colors">ANULUJ</button>
      </div>
    </div>
  )
}
