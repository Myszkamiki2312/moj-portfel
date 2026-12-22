'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { closesUrl } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { isQuoteCurrency, type FxRatesToPln } from '@/lib/utils/currency'
import { fetcher } from '@/lib/utils/fetcher'
import { formatDay, formatPrice, localDay } from '@/lib/utils/formatters'
import { closeOn, entryPurchases, isPositiveFinite, isUsableQuote, purchaseFields } from '@/lib/utils/portfolio'
import type { AssetPrice, DailyClose, Purchase, WatchlistEntry } from '@/types'

const FIRST_DAY = '1970-01-01'

interface PurchaseEditorProps {
  entry: WatchlistEntry
  quote?: AssetPrice
  fxRates: FxRatesToPln
  onClose: () => void
}

/** Lists the purchases of one asset and adds, changes or removes them. */
export default function PurchaseEditor({ entry, quote, fxRates, onClose }: PurchaseEditorProps) {
  const { addToWatchlist, updateWatchlistEntry } = useStore()
  const purchases = entryPurchases(entry)
  const today = localDay()
  const [editing, setEditing] = useState<number | null>(null)
  const [date, setDate] = useState(today)
  const [quantityText, setQuantityText] = useState('')
  // Undefined means "use the market value of that day".
  const [priceText, setPriceText] = useState<string>()
  const [fxText, setFxText] = useState<string>()
  const [error, setError] = useState<string | null>(null)

  const currency = quote?.currency
  const validDate = date >= FIRST_DAY && date <= today
  const past = validDate && date < today
  const year = Number(date.slice(0, 4))
  const { data: closes, isLoading } = useSWR<DailyClose[]>(past ? closesUrl(entry.symbol, entry.type, year) : null, fetcher, { revalidateOnFocus: false })
  // Dollars and euros are kept for every purchase, so the portfolio can be shown in either.
  const { data: fxCloses } = useSWR<DailyClose[][]>(
    past ? ['USDPLN=X', 'EURPLN=X', 'GBPPLN=X'].map(symbol => closesUrl(symbol, 'stock', year)) : null,
    (urls: string[]) => Promise.all(urls.map(url => fetcher(url))),
    { revalidateOnFocus: false }
  )
  const [usd, eur, gbp] = date === today
    ? [fxRates.USD, fxRates.EUR, fxRates.GBP]
    : [0, 1, 2].map(i => closeOn(fxCloses?.[i], date))
  const dayRates: FxRatesToPln = { PLN: 1, USD: usd, EUR: eur, GBP: gbp, GBX: gbp && gbp / 100 }
  const marketPrice = date === today ? (isUsableQuote(quote) ? quote.price : undefined) : closeOn(closes, date)
  const marketFx = isQuoteCurrency(currency) ? dayRates[currency] : undefined
  // Yahoo sends 77.8 as 77.80000305.
  const trimmed = (value: number | undefined) => value === undefined ? '' : String(Number(value.toFixed(value < 1 ? 8 : 4)))
  const shownPrice = priceText ?? trimmed(marketPrice)
  const shownFx = fxText ?? trimmed(marketFx)

  const reset = () => {
    setEditing(null)
    setDate(today)
    setQuantityText('')
    setPriceText(undefined)
    setFxText(undefined)
    setError(null)
  }

  const store = (next: Purchase[]) => {
    addToWatchlist({ symbol: entry.symbol, name: entry.name, type: entry.type })
    updateWatchlistEntry(entry.symbol, purchaseFields(next))
    reset()
  }

  const save = () => {
    const quantity = parseFloat(quantityText)
    const price = parseFloat(shownPrice)
    const fxToPln = currency === 'PLN' ? 1 : parseFloat(shownFx)
    if (!validDate) return setError('Podaj datę zakupu, nie późniejszą niż dzisiaj.')
    if (!isPositiveFinite(quantity)) return setError('Podaj dodatnią ilość.')
    if (!isPositiveFinite(price)) return setError('Podaj dodatnią cenę zakupu.')
    if (!isPositiveFinite(fxToPln)) return setError('Podaj dodatni kurs zakupu do PLN.')
    const purchase: Purchase = { date, quantity, price, fxToPln, ratesToPln: { ...(usd ? { USD: usd } : {}), ...(eur ? { EUR: eur } : {}) } }
    store(editing === null ? [...purchases, purchase] : purchases.map((item, i) => i === editing ? purchase : item))
  }

  const edit = (index: number) => {
    const item = purchases[index]
    setEditing(index)
    setDate(item.date ?? '')
    setQuantityText(String(item.quantity))
    setPriceText(String(item.price))
    setFxText(item.fxToPln?.toString())
    setError(null)
  }

  const field = (label: string, value: string, onChange: (value: string) => void, ariaLabel = label) => (
    <label className="min-w-0 flex-1 text-xs text-muted">
      <span className="mb-1 block">{label}</span>
      <input
        type="number" min="0" step="any" placeholder="0" aria-label={ariaLabel} className="field" value={value}
        onChange={event => { onChange(event.target.value); setError(null) }}
      />
    </label>
  )

  return (
    <form noValidate onSubmit={event => { event.preventDefault(); save() }} className="flex flex-col gap-3 border-t border-line bg-hover p-4">
      <div className="font-medium">Zakupy — {entry.name}</div>
      {purchases.length > 0 && (
        <ul aria-label="Zapisane zakupy" className="flex flex-col text-xs">
          {purchases.map((item, i) => {
            const change = isUsableQuote(quote) ? (quote.price / item.price - 1) * 100 : undefined
            return (
              <li key={i} className={clsx('flex items-center gap-2 border-b border-line py-1.5', editing === i && 'font-medium')}>
                <span className={clsx('w-[84px] shrink-0', !item.date && 'text-warn')}>{item.date ? formatDay(item.date) : 'Bez daty'}</span>
                <span className="num min-w-0 flex-1">{item.quantity.toLocaleString('pl-PL', { maximumFractionDigits: 8 })} × {formatPrice(item.price)}</span>
                {change !== undefined && <span title={`Zmiana ceny w ${currency}, bez kursu waluty`} className={clsx('num', change >= 0 ? 'text-up' : 'text-down')}>{change >= 0 ? '+' : '−'}{Math.abs(change).toFixed(1)}%</span>}
                <button type="button" onClick={() => edit(i)} aria-label={`Edytuj zakup ${i + 1}`} className="px-1 text-muted hover:text-accent">✎</button>
                <button type="button" onClick={() => store(purchases.filter((_, other) => other !== i))} aria-label={`Usuń zakup ${i + 1}`} className="px-1 text-muted hover:text-down">✕</button>
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex gap-3">
        <label className="min-w-0 flex-1 text-xs text-muted">
          <span className="mb-1 block">Data zakupu</span>
          <input
            type="date" aria-label="Data zakupu" min={FIRST_DAY} max={today} className="field" value={date}
            onChange={event => { setDate(event.target.value); setFxText(undefined); setError(null) }}
          />
        </label>
        {field('Ilość', quantityText, setQuantityText)}
      </div>
      <div className="flex gap-3">
        {field(`Cena za sztukę${currency ? ` (${currency})` : ''}`, shownPrice, setPriceText)}
        {currency !== 'PLN' && field(`Kurs ${currency ?? 'waluty'}/PLN`, shownFx, setFxText, 'Kurs zakupu do PLN')}
      </div>
      <p className="text-xs text-muted">
        {isLoading ? 'Szukam ceny z tego dnia…'
          : past && closes && marketPrice === undefined && priceText === undefined ? 'Brak ceny z tego dnia. Wpisz ją z potwierdzenia zakupu.'
            : 'Podpowiadam cenę i kurs z dnia zakupu. Możesz wpisać własne.'}
        {past && ' Ceny uwzględniają późniejsze podziały akcji.'}
      </p>
      {currency && !isQuoteCurrency(currency) && <p className="text-xs text-warn">Wycena w walucie {currency} jest niedostępna.</p>}
      {error && <p role="alert" className="text-xs text-down">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary flex-1">{editing === null ? 'Dodaj zakup' : 'Zapisz zmiany'}</button>
        {editing !== null && <button type="button" onClick={reset} className="btn">Anuluj</button>}
        <button type="button" onClick={onClose} className="btn">Zamknij</button>
      </div>
    </form>
  )
}
