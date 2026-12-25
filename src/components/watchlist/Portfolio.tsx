'use client'
import { useState } from 'react'
import { clsx } from 'clsx'
import Card from '@/components/ui/Card'
import SymbolSearch from '@/components/ui/SymbolSearch'
import { usePortfolioHoldings } from '@/lib/hooks/usePortfolioHoldings'
import { marketInstrument } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { isQuoteCurrency, PORTFOLIO_CURRENCIES, type FxRatesToPln } from '@/lib/utils/currency'
import { formatCurrency, formatPercent } from '@/lib/utils/formatters'
import { calculatePosition, dividendIncome, entryPurchases, heldPurchases, isUsableQuote, realizedGain, type PositionMetrics } from '@/lib/utils/portfolio'
import type { AssetPrice, MarketIndex, SymbolMatch, WatchlistEntry } from '@/types'
import PortfolioDataTools from './PortfolioDataTools'
import PortfolioHistory from './PortfolioHistory'
import PurchaseEditor from './PurchaseEditor'

interface PortfolioProps {
  /** The open list, or null for everything. */
  list: string | null
  entries: WatchlistEntry[]
  quotes: Record<string, AssetPrice>
  fxRates: FxRatesToPln
  indices: MarketIndex[]
  loading: boolean
}

function Gain({ value, percent, currency, className }: { value: number; percent?: number; currency: string; className?: string }) {
  return (
    <span className={clsx('num', value >= 0 ? 'text-up' : 'text-down', className)}>
      {value >= 0 ? '+' : ''}{formatCurrency(value, currency)}{percent !== undefined && ` (${formatPercent(percent)})`}
    </span>
  )
}

/** Value, gains and transactions of everything bought. */
export default function Portfolio({ list, entries, quotes, fxRates, indices, loading }: PortfolioProps) {
  const { watchlist, baseCurrency, setBaseCurrency, addToWatchlist, setSelectedSymbol } = useStore()
  const [editing, setEditing] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const owned = entries.filter(entry => entryPurchases(entry).length > 0)
  const rows = owned.map(entry => {
    const quote = quotes[entry.symbol]
    const held = heldPurchases(entry).length > 0
    return {
      entry,
      quote,
      held,
      position: held ? calculatePosition(entry, quote, baseCurrency, fxRates) : null,
      realized: !entry.sales?.length ? 0 : isQuoteCurrency(quote?.currency) ? realizedGain(entry, quote.currency, baseCurrency, fxRates) : null,
    }
  })
  const { holdings, fx } = usePortfolioHoldings(owned, quotes, fxRates)
  const dividends = Object.fromEntries(holdings.map(holding => [holding.symbol, dividendIncome(holding, fx, baseCurrency, fxRates)]))
  const dividendTotal = Object.values(dividends).flat().reduce((sum, item) => sum + item.amount, 0)
  // Totals wait for every price: a missing one would look like a loss.
  const complete = rows.every(row => (!row.held || row.position) && row.realized !== null)
  const positions = rows.map(row => row.position).filter((position): position is PositionMetrics => position !== null)
  const value = positions.reduce((sum, position) => sum + position.value, 0)
  const cost = positions.reduce((sum, position) => sum + position.cost, 0)
  // Crypto is priced in dollars, but it is a risk of its own.
  const groups = new Map<string, number>()
  for (const { entry, quote, position } of rows) {
    if (!position) continue
    const group = entry.type === 'crypto' ? 'Krypto' : quote.currency === 'GBX' ? 'GBP' : quote.currency
    groups.set(group, (groups.get(group) ?? 0) + position.value)
  }
  const share = (part: number) => `${Math.round(part / value * 100)}%`
  const realized = rows.reduce((sum, row) => sum + (row.realized ?? 0), 0)
  const hasSales = owned.some(entry => entry.sales?.length)
  const fxDetails = indices
    .filter(index => index.quality !== 'demo' && ['USDPLN', 'EURPLN', 'GBPPLN'].includes(index.symbol))
    .map(index => `${index.name}: ${index.source}`).join('\n')
  const edited = watchlist.find(entry => entry.symbol === editing)
  const editor = edited && (
    <PurchaseEditor key={edited.symbol} entry={edited} quote={quotes[edited.symbol]} fxRates={fxRates} dividends={dividends[edited.symbol]} onClose={() => setEditing(null)} />
  )

  const pick = ({ symbol, name, type }: SymbolMatch) => {
    if (marketInstrument(symbol)) return setMessage('Do portfela dodasz akcje, ETF-y i krypto.')
    addToWatchlist({ symbol, name, type })
    setEditing(symbol)
    setSearching(false)
    setMessage(null)
  }

  return (
    <Card
      title={list === null ? 'Mój portfel' : `Portfel: ${list}`}
      action={
        <div className="flex" role="group" aria-label="Waluta portfela">
          {PORTFOLIO_CURRENCIES.map(currency => (
            <button
              key={currency} type="button" onClick={() => setBaseCurrency(currency)} aria-pressed={currency === baseCurrency}
              title={`Przelicz na ${currency}`} className={clsx('chip !px-2', currency === baseCurrency && 'chip-on')}
            >
              {currency}
            </button>
          ))}
        </div>
      }
    >
      {!owned.length ? (
        <p className="px-4 pb-3 text-muted">Dodaj pierwszy zakup, a zobaczysz tu wartość portfela, zysk i jego historię.</p>
      ) : complete ? (
        <div className="px-4 pb-3">
          <div className="num text-2xl">{formatCurrency(value, baseCurrency)}</div>
          <dl className="mt-1 flex flex-col gap-1 text-xs">
            {cost > 0 && <>
              <div className="flex justify-between gap-2"><dt className="text-muted">Zysk z posiadanych</dt><dd><Gain value={value - cost} percent={(value / cost - 1) * 100} currency={baseCurrency} className="font-medium" /></dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted">Koszt</dt><dd className="num">{formatCurrency(cost, baseCurrency)}</dd></div>
              <div className="flex justify-between gap-2" title="Według waluty notowania; krypto osobno"><dt className="text-muted">Podział</dt><dd className="num text-right">{[...groups].sort((a, b) => b[1] - a[1]).map(([group, part]) => `${group} ${share(part)}`).join(' · ')}</dd></div>
            </>}
            {hasSales && <div className="flex justify-between gap-2" title="Po prowizjach, przed podatkiem"><dt className="text-muted">Zysk ze sprzedaży</dt><dd><Gain value={realized} currency={baseCurrency} className="font-medium" /></dd></div>}
            {dividendTotal > 0 && <div className="flex justify-between gap-2" title="Wyliczone z dat zakupów, przed podatkiem"><dt className="text-muted">Dywidendy brutto</dt><dd><Gain value={dividendTotal} currency={baseCurrency} className="font-medium" /></dd></div>}
          </dl>
          {positions.some(position => position.estimatedPurchaseFx) && (
            <p className="mt-2 text-xs text-warn" title="Otwórz zakup i uzupełnij jego datę">⚠ Zakupy bez kursu waluty z dnia zakupu są liczone po bieżącym</p>
          )}
          <PortfolioHistory entries={owned} quotes={quotes} baseCurrency={baseCurrency} fxRates={fxRates} />
          {fxDetails && (
            <p className="num mt-2 text-xs text-muted" title={fxDetails}>
              {(['USD', 'EUR', 'GBP'] as const).flatMap(currency => fxRates[currency] ? `${currency}/PLN ${fxRates[currency].toFixed(4).replace('.', ',')}` : []).join(' · ')}
            </p>
          )}
        </div>
      ) : (
        <p role="status" className={clsx('px-4 pb-3 text-xs', loading ? 'text-muted' : 'text-warn')}>
          {loading ? 'Wczytuję wycenę…'
            : rows.some(row => !isUsableQuote(row.quote)) ? 'Brak pełnej wyceny portfela. Oczekiwanie na rzeczywiste kursy pozycji.'
              : 'Brak pełnej wyceny portfela. Brakuje kursu FX lub obsługi waluty notowania.'}
        </p>
      )}

      <ul aria-label="Pozycje w portfelu">
        {rows.map(({ entry, held, position, realized: sold }) => (
          <li key={entry.symbol} className="border-t border-line">
            <div className="flex items-center gap-3 px-4 py-2.5">
              <button type="button" onClick={() => setSelectedSymbol(entry.symbol, entry.type)} className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium hover:text-accent">{entry.name}</span>
                <span className="num block text-xs text-muted">
                  {held ? `${entry.quantity?.toLocaleString('pl-PL', { maximumFractionDigits: 8 })} szt.` : 'Sprzedane'} · {entry.symbol}{complete && position && ` · ${share(position.value)}`}
                </span>
                {complete && position && positions.length > 1 && (
                  <span aria-hidden="true" title="Udział w portfelu" className="mt-1 block h-1 overflow-hidden rounded-full bg-hover">
                    <span className="block h-full rounded-full" style={{ width: `${position.value / value * 100}%`, background: 'rgb(var(--series-1))' }} />
                  </span>
                )}
              </button>
              <div className="text-right">
                {position ? <>
                  <div className="num">{formatCurrency(position.value, baseCurrency)}</div>
                  <div className="text-xs"><Gain value={position.pnl} percent={position.pnlPct} currency={baseCurrency} /></div>
                </> : held ? <div className="text-xs text-muted">Brak wyceny</div>
                  : sold !== null && <Gain value={sold} currency={baseCurrency} />}
              </div>
              <button
                type="button" aria-expanded={editing === entry.symbol} aria-label={`Transakcje ${entry.symbol}`} title="Kupno i sprzedaż"
                onClick={() => setEditing(editing === entry.symbol ? null : entry.symbol)} className="px-1 text-muted hover:text-accent"
              >
                ✎
              </button>
            </div>
            {editing === entry.symbol && editor}
          </li>
        ))}
      </ul>
      {!owned.some(entry => entry.symbol === editing) && editor}

      <div className="flex flex-col gap-3 border-t border-line p-3">
        {searching ? <>
          <SymbolSearch autoFocus label="Nazwa lub symbol" onSelect={pick} />
          {message && <p role="alert" className="text-xs text-down">{message}</p>}
          <button type="button" onClick={() => { setSearching(false); setMessage(null) }} className="btn">Anuluj</button>
        </> : <button type="button" onClick={() => setSearching(true)} className="btn w-full">+ Dodaj zakup</button>}
      </div>
      <PortfolioDataTools currencies={Object.fromEntries(Object.values(quotes).map(quote => [quote.symbol, quote.currency]))} />
    </Card>
  )
}
