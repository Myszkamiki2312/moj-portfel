'use client'
import { useState, useRef, useEffect, useMemo } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { symbolTaken } from '@/lib/store/symbolTaken'
import { useStore } from '@/lib/store/useStore'
import { formatPrice } from '@/lib/utils/formatters'
import { displayWatchlistPrices, fetchWatchlistPrices, type WatchlistPricesError, watchlistPricesKey, watchlistPricesWarning } from '@/lib/utils/watchlistPrices'
import {
  buildFxRates,
  convertMoney,
  isQuoteCurrency,
} from '@/lib/utils/currency'
import type { AssetPrice, MarketIndex, SymbolMatch, WatchlistEntry } from '@/types'
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import SymbolSearch from '@/components/ui/SymbolSearch'
import { marketInstrument } from '@/lib/markets'
import { confirmRemoval, isPositiveFinite, isUsableQuote } from '@/lib/utils/portfolio'
import Portfolio from './Portfolio'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export default function Watchlist() {
  const {
    watchlist,
    selectedSymbol,
    selectedType,
    setSelectedSymbol,
    removeFromWatchlist,
    checkAlerts,
    alerts,
    baseCurrency,
  } = useStore()

  const prevPrices = useRef<Record<string, number>>({})
  const [flashMap, setFlashMap] = useState<Record<string, 'up' | 'down' | null>>({})
  const flashTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { lists, createList, deleteList, toggleInList } = useStore()
  const [openList, setOpenList] = useState<string | null>(null)
  const list = openList !== null && lists.includes(openList) ? openList : null
  const entries = list === null ? watchlist : watchlist.filter(entry => entry.lists?.includes(list))

  useEffect(() => () => { if (flashTimeout.current) clearTimeout(flashTimeout.current) }, [])

  const { data: quotes, isLoading: pricesLoading, error: pricesError } = useSWR<AssetPrice[], WatchlistPricesError>(
    watchlistPricesKey(watchlist),
    fetchWatchlistPrices,
    {
      refreshInterval: 15000,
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
  const fxRates = buildFxRates(indices)
  const hasDemoPrices = prices.some(price => price.quality === 'demo')
  const hasDelayedPrices = prices.some(price => price.quality === 'delayed')
  const qualityBadge = prices.length === 0
    ? pricesLoading && !pricesError ? 'Ładowanie' : 'Brak cen'
    : hasDemoPrices ? 'Część danych demo' : hasDelayedPrices ? prices.every(price => price.quality === 'delayed') ? 'Opóźnione' : 'Część opóźniona' : 'Na żywo'
  const qualityColor = prices.length === 0 ? pricesError ? 'red' : 'muted' : hasDemoPrices || hasDelayedPrices ? 'amber' : 'green'

  return (
    <div className="flex flex-col gap-6">
    <Portfolio list={list} entries={entries} quotes={priceMap} fxRates={fxRates} indices={indices} loading={pricesLoading && !pricesError} />
    <Card
      title="Obserwowane"
      badge={qualityBadge}
      badgeColor={qualityColor}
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
          const isSelected = selectedSymbol === entry.symbol && selectedType === entry.type
          const flash = flashMap[entry.symbol]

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
                        onClick={e => { e.stopPropagation(); if (list === null) { if (confirmRemoval(entry)) removeFromWatchlist(entry.symbol) } else toggleInList(entry.symbol, list) }}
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
                </div>
                <div className="w-[76px] shrink-0 text-right" title="Zmiana dzienna"><ChangePill percent={p?.changePercent24h} /></div>
              </div>

            </div>
          )
        })}

        <AddSymbol list={list} />
      </div>

      </>
      )}
    </Card>
    </div>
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
    const taken = symbolTaken(watchlist, symbol, type)
    if (taken) return setMessage(taken)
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
