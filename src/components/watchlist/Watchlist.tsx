'use client'
import { useState, useRef, useEffect, useMemo } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { useStore } from '@/lib/store/useStore'
import { formatCurrency, formatPrice } from '@/lib/utils/formatters'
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
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'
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
    ? pricesLoading && !pricesError ? 'Ładowanie' : 'Brak cen'
    : hasDemoPrices ? 'Część danych demo' : hasDelayedPrices ? 'Opóźnione' : 'Na żywo'
  const qualityColor = prices.length === 0 ? pricesError ? 'red' : 'muted' : hasDemoPrices || hasDelayedPrices ? 'amber' : 'green'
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
    <Card
      title="Obserwowane"
      badge={qualityBadge}
      badgeColor={qualityColor}
      action={
        <div className="flex" role="group" aria-label="Waluta portfela">
          {PORTFOLIO_CURRENCIES.map(currency => (
            <button
              key={currency}
              type="button"
              onClick={() => setBaseCurrency(currency)}
              aria-pressed={currency === baseCurrency}
              title={`Przelicz na ${currency}`}
              className={clsx('chip !px-2', currency === baseCurrency && 'chip-on')}
            >
              {currency}
            </button>
          ))}
        </div>
      }
    >
      {pricesWarning && (
        <p role="status" className={clsx('px-4 py-2 text-xs', prices.length ? 'text-warn' : 'text-down')}>⚠ {pricesWarning}</p>
      )}
      {(pricesLoading && !pricesError && prices.length === 0) ? <SkeletonBlock rows={8} /> : (
      <>
      <div className="flex flex-col">
        {watchlist.map(entry => {
          const p = priceMap[entry.symbol]
          const isSelected = selectedSymbol === entry.symbol
          const flash = flashMap[entry.symbol]
          const hasPos = hasPosition(entry)
          const position = hasPos ? calculatePosition(entry, p, baseCurrency, fxRates) : null

          // Convert the displayed price into the selected base currency --
          // falls back to the native price/currency if conversion isn't
          // possible (unsupported currency or missing FX rate).
          const convertedPrice = p && isPositiveFinite(p.price) && isQuoteCurrency(p.currency)
            ? convertMoney(p.price, p.currency, baseCurrency, fxRates)
            : null
          const displayCurrency = convertedPrice != null ? baseCurrency : p?.currency
          const name = entry.name !== entry.symbol ? entry.name : p?.name.split(' / ')[0] ?? entry.name

          return (
            <div key={entry.symbol} data-symbol={entry.symbol} className="border-t border-line">
              <div
                onClick={() => {
                  setSelectedSymbol(entry.symbol, entry.type)
                  // Close editor if another row is clicked
                  if (editingSymbol && editingSymbol !== entry.symbol) setEditingSymbol(null)
                }}
                className={clsx(
                  'group flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors',
                  flash === 'up' ? 'flash-up' : flash === 'down' ? 'flash-down' : '',
                  isSelected ? 'bg-accent-soft' : 'hover:bg-hover',
                )}
              >
                <div className="min-w-0 flex-1">
                  <button type="button" aria-current={isSelected || undefined} className="block max-w-full truncate text-left font-medium">{name}</button>
                  <div className="flex items-center gap-1 text-xs text-muted">
                    <span>{entry.symbol}</span>
                    {/* Touch screens have no hover, so the actions stay visible there. */}
                    <span className="flex transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:opacity-0">
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setEditingSymbol(s => s === entry.symbol ? null : entry.symbol) }}
                        title="Ustaw pozycję"
                        aria-label={`Ustaw pozycję ${entry.symbol}`}
                        className="rounded px-1.5 hover:text-accent"
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); removeFromWatchlist(entry.symbol) }}
                        title={`Usuń ${entry.symbol}`}
                        aria-label={`Usuń ${entry.symbol}`}
                        className="rounded px-1.5 hover:text-down"
                      >
                        ✕
                      </button>
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  <div className="num">
                    {convertedPrice != null ? formatPrice(convertedPrice) : p && isPositiveFinite(p.price) ? formatPrice(p.price) : '—'}
                    {displayCurrency && displayCurrency !== baseCurrency && <span className="ml-1 text-xs text-muted">{displayCurrency}</span>}
                  </div>
                  {position && (
                    <div className={clsx('num text-xs', position.pnl >= 0 ? 'text-up' : 'text-down')} title="Zysk lub strata na pozycji">
                      {position.pnl >= 0 ? '+' : ''}{formatCurrency(position.pnl, baseCurrency)} ({position.pnlPct >= 0 ? '+' : ''}{position.pnlPct.toFixed(1)}%)
                    </div>
                  )}
                  {hasPos && !position && <div className="text-xs text-muted">Brak wyceny</div>}
                </div>
                <div className="w-[76px] shrink-0 text-right" title="Zmiana dzienna"><ChangePill percent={p?.changePercent24h} /></div>
              </div>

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
        <div className="border-t border-line px-4 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">Mój portfel</span>
            <span className="num text-lg">{formatCurrency(totalValue, baseCurrency)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted">Koszt: <span className="num">{formatCurrency(totalCost, baseCurrency)}</span></span>
            <span className={clsx('num font-medium', totalPnl >= 0 ? 'text-up' : 'text-down')}>
              {totalPnl >= 0 ? '+' : ''}{formatCurrency(totalPnl, baseCurrency)} ({totalPnlPct >= 0 ? '+' : ''}{totalPnlPct.toFixed(2)}%)
            </span>
          </div>
          {usesEstimatedPurchaseFx && (
            <p className="mt-2 text-xs text-warn" title="Otwórz edycję pozycji i wpisz historyczny kurs waluty do PLN">
              ⚠ Stare pozycje bez kursu zakupu używają bieżącego FX
            </p>
          )}
          {fxIndices.length > 0 && (
            <p className="num mt-2 text-xs text-muted" title={fxDetails}>
              {fxRates.USD ? `USD/PLN ${fxRates.USD.toFixed(4)}` : 'USD/PLN —'}
              {' · '}
              {fxRates.EUR ? `EUR/PLN ${fxRates.EUR.toFixed(4)}` : 'EUR/PLN —'}
              {fxRates.GBP ? ` · GBP/PLN ${fxRates.GBP.toFixed(4)}` : ''}
            </p>
          )}
        </div>
      )}
      {hasPortfolio && !portfolioPricesLoaded && !pricesLoading && (
        <p role="status" className="border-t border-line px-4 py-3 text-xs text-warn">
          {hasMissingPortfolioQuote
            ? 'Brak pełnej wyceny portfela. Oczekiwanie na rzeczywiste kursy pozycji.'
            : 'Brak pełnej wyceny portfela. Brakuje kursu FX lub obsługi waluty notowania.'}
        </p>
      )}
      <PortfolioDataTools currencies={currencies} />
      </>
      )}
    </Card>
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
    <div className="flex flex-col gap-3 border-t border-line bg-hover p-4">
      <div className="font-medium">
        Pozycja — {entry.symbol}
      </div>
      <div className="flex gap-3">
        <div className="flex-1">
          <div className="mb-1 text-xs text-muted">Ilość</div>
          <input
            value={qty}
            onChange={e => { setQty(e.target.value); setError(null) }}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            type="number"
            aria-label="Ilość"
            min="0"
            step="any"
            placeholder="0"
            className="field"
            autoFocus
          />
        </div>
        <div className="flex-1">
          <div className="mb-1 text-xs text-muted">Śr. cena{quoteCurrency ? ` (${quoteCurrency})` : ''}</div>
          <input
            value={avg}
            onChange={e => { setAvg(e.target.value); setError(null) }}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            type="number"
            aria-label={quoteCurrency ? `Śr. cena (${quoteCurrency})` : 'Śr. cena'}
            min="0"
            step="any"
            placeholder="0"
            className="field"
          />
        </div>
      </div>
      {quoteCurrency !== 'PLN' && (
        <div>
          <div className="mb-1 text-xs text-muted">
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
            className="field"
          />
          <div className="mt-1 text-xs text-muted">
            Bieżący: {currentFxToPln?.toFixed(quoteCurrency === 'GBX' ? 6 : 4) ?? '—'} PLN
            {quoteCurrency === 'GBX' ? ' za 1 pens' : ''}
          </div>
        </div>
      )}
      {quoteCurrency && !isQuoteCurrency(quoteCurrency) && (
        <div className="text-xs text-warn">Wycena w walucie {quoteCurrency} jest niedostępna.</div>
      )}
      {error && <div role="alert" className="text-xs text-warn">{error}</div>}
      {preview && (
        <div className="text-xs text-muted">
          Wartość:{' '}
          <span className="text-ink num">{formatCurrency(preview.value, baseCurrency)}</span>
          {' · '}
          P&L:{' '}
          <span className={clsx(
            'num font-medium',
            preview.pnl >= 0 ? 'text-up' : 'text-down'
          )}>
            {formatCurrency(preview.pnl, baseCurrency)}
          </span>
        </div>
      )}
      <div className="flex gap-1">
        <button type="button" onClick={handleSave} className="btn-primary flex-1">Zapisz</button>
        <button type="button" onClick={handleClear} className="btn">Wyczyść</button>
        <button type="button" onClick={onClose} className="btn">Zamknij</button>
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
    <div className="border-t border-line p-3">
      <button type="button" onClick={() => setOpen(true)} className="btn w-full">+ Dodaj symbol</button>
    </div>
  )

  return (
    <div className="flex flex-col gap-3 border-t border-line p-4">
      <input
        value={symbol}
        onChange={e => { setSymbol(e.target.value); setError(null) }}
        onKeyDown={e => e.key === 'Enter' && handleAdd()}
        placeholder="Symbol (AAPL, BTC…)"
        aria-label="Symbol"
        aria-invalid={!!error}
        className={clsx('field', error && '!border-down')}
        autoFocus
      />
      {error && <p role="alert" className="text-xs text-down">{error}</p>}
      <div className="flex gap-1" role="group" aria-label="Typ aktywa">
        {(['stock', 'crypto'] as const).map(t => (
          <button key={t} type="button" onClick={() => setType(t)} aria-pressed={type === t} className={clsx('chip flex-1', type === t && 'chip-on')}>
            {t === 'stock' ? 'Akcja' : 'Krypto'}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={handleAdd} className="btn-primary flex-1">Dodaj</button>
        <button type="button" onClick={() => { setOpen(false); setError(null) }} className="btn flex-1">Anuluj</button>
      </div>
    </div>
  )
}
