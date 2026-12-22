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
  isQuoteCurrency,
  PORTFOLIO_CURRENCIES,
} from '@/lib/utils/currency'
import type { AssetPrice, MarketIndex, PortfolioCurrency, SymbolMatch, WatchlistEntry } from '@/types'
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import SymbolSearch from '@/components/ui/SymbolSearch'
import { marketInstrument } from '@/lib/markets'
import { calculatePosition, entryPurchases, isPositiveFinite, isUsableQuote, type PositionMetrics } from '@/lib/utils/portfolio'
import PortfolioHistory from './PortfolioHistory'
import PurchaseEditor from './PurchaseEditor'
import PortfolioDataTools from './PortfolioDataTools'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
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
  const { lists, createList, deleteList, toggleInList } = useStore()
  const [openList, setOpenList] = useState<string | null>(null)
  const list = openList !== null && lists.includes(openList) ? openList : null
  const entries = list === null ? watchlist : watchlist.filter(entry => entry.lists?.includes(list))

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
  const portfolioEntries = entries.filter(entry => entryPurchases(entry).length > 0)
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
      <ListTabs lists={lists} active={list} onOpen={setOpenList} onCreate={createList} onDelete={deleteList} />
      {pricesWarning && (
        <p role="status" className={clsx('px-4 py-2 text-xs', prices.length ? 'text-warn' : 'text-down')}>⚠ {pricesWarning}</p>
      )}
      {(pricesLoading && !pricesError && prices.length === 0) ? <SkeletonBlock rows={8} /> : (
      <>
      <div className="flex flex-col">
        {!entries.length && <p className="border-t border-line px-4 py-3 text-muted">{list === null ? 'Brak obserwowanych aktywów.' : 'Lista jest pusta. Dodaj symbol poniżej.'}</p>}
        {entries.map(entry => {
          const p = priceMap[entry.symbol]
          const isSelected = selectedSymbol === entry.symbol
          const flash = flashMap[entry.symbol]
          const hasPos = entryPurchases(entry).length > 0
          const position = hasPos ? calculatePosition(entry, p, baseCurrency, fxRates) : null

          // Convert the displayed price into the selected base currency --
          // falls back to the native price/currency if conversion isn't
          // possible (unsupported currency or missing FX rate).
          const instrument = marketInstrument(entry.symbol)
          const isIndex = instrument?.kind === 'Indeks'
          const convertedPrice = p && !isIndex && isPositiveFinite(p.price) && isQuoteCurrency(p.currency)
            ? convertMoney(p.price, p.currency, baseCurrency, fxRates)
            : null
          const displayCurrency = isIndex ? 'pkt' : convertedPrice != null ? baseCurrency : p?.currency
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
                      {!instrument && <button
                        type="button"
                        onClick={e => { e.stopPropagation(); setEditingSymbol(s => s === entry.symbol ? null : entry.symbol) }}
                        title="Zakupy: data, ilość i cena"
                        aria-label={`Zakupy ${entry.symbol}`}
                        className="rounded px-1.5 hover:text-accent"
                      >
                        ✎
                      </button>}
                      <button
                        type="button"
                        onClick={e => { e.stopPropagation(); if (list === null) removeFromWatchlist(entry.symbol); else toggleInList(entry.symbol, list) }}
                        title={list === null ? `Usuń ${entry.symbol}` : `Usuń ${entry.symbol} z listy ${list}`}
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
                <PurchaseEditor
                  entry={entry}
                  quote={p}
                  fxRates={fxRates}
                  onClose={() => setEditingSymbol(null)}
                />
              )}
            </div>
          )
        })}

        <AddSymbol list={list} />
      </div>

      {/* Portfolio summary — only shown once all prices loaded to avoid fake P&L on mount */}
      {hasPortfolio && totalCost > 0 && portfolioPricesLoaded && (
        <div className="border-t border-line px-4 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium">{list === null ? 'Mój portfel' : `Portfel: ${list}`}</span>
            <span className="num text-lg">{formatCurrency(totalValue, baseCurrency)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted">Koszt: <span className="num">{formatCurrency(totalCost, baseCurrency)}</span></span>
            <span className={clsx('num font-medium', totalPnl >= 0 ? 'text-up' : 'text-down')}>
              {totalPnl >= 0 ? '+' : ''}{formatCurrency(totalPnl, baseCurrency)} ({totalPnlPct >= 0 ? '+' : ''}{totalPnlPct.toFixed(2)}%)
            </span>
          </div>
          {usesEstimatedPurchaseFx && (
            <p className="mt-2 text-xs text-warn" title="Otwórz zakup i uzupełnij jego datę">
              ⚠ Zakupy bez kursu waluty z dnia zakupu są liczone po bieżącym
            </p>
          )}
          <PortfolioHistory entries={portfolioEntries} quotes={priceMap} baseCurrency={baseCurrency} fxRates={fxRates} />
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

function ListTabs({ lists, active, onOpen, onCreate, onDelete }: {
  lists: string[]
  active: string | null
  onOpen: (list: string | null) => void
  onCreate: (name: string) => void
  onDelete: (name: string) => void
}) {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const create = () => {
    const clean = name.trim().slice(0, 30)
    if (clean) { onCreate(clean); onOpen(clean) }
    setName('')
    setNaming(false)
  }

  return (
    <div className="flex flex-wrap items-center gap-1 px-4 pb-3">
      {[null, ...lists].map(item => (
        <button key={item ?? ''} type="button" aria-pressed={item === active} onClick={() => onOpen(item)} className={clsx('chip max-w-full truncate', item === active && 'chip-on')}>{item ?? 'Wszystkie'}</button>
      ))}
      <button type="button" aria-expanded={naming} onClick={() => setNaming(!naming)} className="chip">+ Lista</button>
      {active !== null && <button type="button" onClick={() => { onDelete(active); onOpen(null) }} className="chip hover:text-down" title="Aktywa pozostaną w obserwowanych">Usuń listę</button>}
      {naming && (
        <form className="mt-2 flex w-full gap-2" onSubmit={event => { event.preventDefault(); create() }}>
          <input value={name} onChange={event => setName(event.target.value)} maxLength={30} aria-label="Nazwa listy" placeholder="Nazwa listy" className="field" autoFocus />
          <button type="submit" className="btn-primary">Utwórz</button>
        </form>
      )}
    </div>
  )
}

function AddSymbol({ list }: { list: string | null }) {
  const { addToWatchlist, toggleInList, watchlist } = useStore()
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const add = ({ symbol, name, type }: SymbolMatch) => {
    const existing = watchlist.find(entry => entry.symbol === symbol)
    if (list === null ? existing : existing?.lists?.includes(list)) {
      setMessage(`${symbol} już na liście`)
      return
    }
    addToWatchlist({ symbol, name, type })
    if (list !== null) toggleInList(symbol, list)
    setOpen(false)
    setMessage(null)
  }

  if (!open) return (
    <div className="border-t border-line p-3">
      <button type="button" onClick={() => setOpen(true)} className="btn w-full">+ Dodaj symbol</button>
    </div>
  )

  return (
    <div className="flex flex-col gap-3 border-t border-line p-4">
      <SymbolSearch autoFocus label="Nazwa lub symbol" onSelect={add} />
      {message && <p role="alert" className="text-xs text-down">{message}</p>}
      <button type="button" onClick={() => { setOpen(false); setMessage(null) }} className="btn">Anuluj</button>
    </div>
  )
}
