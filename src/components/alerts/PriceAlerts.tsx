'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { cleanSymbol as toSymbol } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { formatPrice } from '@/lib/utils/formatters'
import { displayWatchlistPrices, fetchWatchlistPrices, type WatchlistPricesError, watchlistPricesKey, watchlistPricesWarning } from '@/lib/utils/watchlistPrices'
import type { AssetPrice, PriceAlert } from '@/types'
import Card from '@/components/ui/Card'
import BackgroundAlerts from './BackgroundAlerts'

export default function PriceAlerts() {
  const { alerts, addAlert, removeAlert, clearTriggeredAlerts, selectedSymbol, watchlist, backgroundAlertIds, pendingBackgroundAlertIds } = useStore()
  const [open, setOpen] = useState(false)
  const [symbol, setSymbol] = useState('')
  const [price, setPrice] = useState('')
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [error, setError] = useState<string | null>(null)
  const { data: cachedQuotes, error: pricesError } = useSWR<AssetPrice[], WatchlistPricesError>(watchlistPricesKey(watchlist), fetchWatchlistPrices, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  })
  const quotes = displayWatchlistPrices(cachedQuotes, pricesError)
  const pricesWarning = watchlistPricesWarning(pricesError)
  const quoteCurrencies = Object.fromEntries(quotes.filter(quote => quote.quality !== 'demo').map(quote => [quote.symbol, quote.currency]))
  const cleanSymbol = toSymbol(symbol)
  const currency = quoteCurrencies[cleanSymbol]

  const handleAdd = () => {
    const targetPrice = parseFloat(price)
    if (!cleanSymbol) { setError('Wprowadź symbol'); return }
    if (!isFinite(targetPrice) || targetPrice <= 0) { setError('Podaj prawidłową cenę'); return }
    addAlert({ symbol: cleanSymbol, targetPrice, direction, active: true, ...(currency ? { currency } : {}) })
    setSymbol('')
    setPrice('')
    setError(null)
    setOpen(false)
  }

  const active = alerts.filter(a => a.active && !a.triggered)
  const triggered = alerts.filter(a => a.triggered)

  return (
    <Card
      title="Alerty cenowe"
      badge={active.length > 0 ? `Aktywne: ${active.length}` : undefined}
      action={
        <button type="button" onClick={() => { setSymbol(selectedSymbol); setError(null); setOpen(!open) }} aria-expanded={open} className="btn">
          + Alert
        </button>
      }
    >
      {pricesWarning && <p role="status" className="px-4 py-2 text-xs text-warn">⚠ {pricesWarning}</p>}
      {open && (
        <div className="flex flex-col gap-3 border-t border-line p-4">
          <div className="flex gap-2">
            <input
              value={symbol}
              onChange={e => { setSymbol(e.target.value); setError(null) }}
              placeholder="Symbol"
              aria-label="Symbol"
              className={clsx('field', error && !symbol.trim() && '!border-down')}
            />
            <input
              value={price}
              onChange={e => { setPrice(e.target.value); setError(null) }}
              onKeyDown={e => e.key === 'Enter' && handleAdd()}
              type="number"
              placeholder={currency ? `Cena (${currency})` : 'Cena'}
              aria-label={currency ? `Cena w ${currency}` : 'Cena w walucie notowania'}
              className={clsx('field', error && symbol.trim() && '!border-down')}
            />
          </div>
          {!currency && <p className="text-xs text-muted">Próg w walucie notowania. Kod waluty pojawi się po pobraniu kursu.</p>}
          {error && <p role="alert" className="text-xs text-down">{error}</p>}
          <div className="flex gap-1" role="group" aria-label="Kierunek">
            {(['above', 'below'] as const).map(d => (
              <button key={d} type="button" onClick={() => setDirection(d)} aria-pressed={direction === d} className={clsx('chip flex-1', direction === d && 'chip-on')}>
                {d === 'above' ? '↑ Powyżej' : '↓ Poniżej'}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={handleAdd} className="btn-primary flex-1">Utwórz</button>
            <button type="button" onClick={() => { setOpen(false); setError(null) }} className="btn flex-1">Anuluj</button>
          </div>
        </div>
      )}

      {active.length === 0 && triggered.length === 0 && !open && (
        <p className="px-4 pb-4 text-muted">Dostaniesz powiadomienie, gdy cena przekroczy ustawiony próg.</p>
      )}

      {active.map(alert => (
        <AlertRow
          key={alert.id}
          alert={alert}
          currency={alert.currency ?? quoteCurrencies[alert.symbol]}
          onRemove={removeAlert}
          missingFromWatchlist={!watchlist.some(w => w.symbol === alert.symbol)}
          background={backgroundAlertIds.includes(alert.id) ? 'active' : pendingBackgroundAlertIds.includes(alert.id) ? 'pending' : undefined}
        />
      ))}

      {triggered.length > 0 && (
        <>
          <div className="flex items-center justify-between border-t border-line bg-hover px-4 py-1.5 text-xs">
            <span className="font-medium">Wyzwolone</span>
            <button type="button" onClick={clearTriggeredAlerts} className="text-muted hover:text-down">Wyczyść</button>
          </div>
          {triggered.map(alert => (
            <AlertRow key={alert.id} alert={alert} currency={alert.currency ?? quoteCurrencies[alert.symbol]} onRemove={removeAlert} />
          ))}
        </>
      )}
      <BackgroundAlerts quoteCurrencies={quoteCurrencies} />
    </Card>
  )
}

function AlertRow({
  alert,
  currency,
  onRemove,
  background,
  missingFromWatchlist = false,
}: {
  alert: PriceAlert
  currency?: string
  onRemove: (id: string) => void
  background?: 'active' | 'pending'
  missingFromWatchlist?: boolean
}) {
  return (
    <div className="border-t border-line px-4 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className={clsx('flex min-w-0 flex-wrap items-baseline gap-x-2', alert.triggered && 'text-muted')}>
          <span className="font-medium">{alert.symbol}</span>
          <span className="num">{alert.direction === 'above' ? 'powyżej' : 'poniżej'} {formatPrice(alert.targetPrice)}{currency ? ` ${currency}` : ''}</span>
          {background && <span className="text-xs text-accent">{background === 'active' ? 'W tle' : 'Oczekuje'}</span>}
        </div>
        <button
          type="button"
          onClick={() => onRemove(alert.id)}
          disabled={!!background}
          title={background ? 'Zatrzymaj alerty w tle lub potwierdź ich stan przed usunięciem.' : 'Usuń alert'}
          aria-label={`Usuń alert ${alert.symbol}`}
          className="rounded px-1.5 text-muted hover:text-down disabled:opacity-40"
        >
          ✕
        </button>
      </div>
      {missingFromWatchlist && !alert.triggered && !background && (
        <p className="mt-0.5 text-xs text-warn">⚠ Dodaj {alert.symbol} do obserwowanych, by monitorować cenę</p>
      )}
    </div>
  )
}
