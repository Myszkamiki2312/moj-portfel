'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { closesUrl } from '@/lib/markets'
import { symbolTaken } from '@/lib/store/symbolTaken'
import { useStore } from '@/lib/store/useStore'
import { isQuoteCurrency, type FxRatesToPln } from '@/lib/utils/currency'
import { fetcher } from '@/lib/utils/fetcher'
import { formatDay, formatPercent, formatPrice, localDay } from '@/lib/utils/formatters'
import { closeOn, entryPurchases, heldPurchases, isPositiveFinite, isUsableQuote, matchSales, transactionFields, type DividendIncome } from '@/lib/utils/portfolio'
import type { AssetPrice, DailyClose, Purchase, Sale, WatchlistEntry } from '@/types'

const FIRST_DAY = '1970-01-01'

type Side = 'purchase' | 'sale'
const WORDS = {
  purchase: { genitive: 'zakupu', accusative: 'zakup' },
  sale: { genitive: 'sprzedaży', accusative: 'sprzedaż' },
}

/** The same transaction, also after a copy from another tab or the cloud, which moves rows and rebuilds objects. */
function sameTransaction(a: Purchase, b: Purchase): boolean {
  const content = (item: Purchase) => JSON.stringify([item.date, item.quantity, item.price, item.fxToPln, item.fee || 0, item.ratesToPln?.USD, item.ratesToPln?.EUR])
  return content(a) === content(b)
}

const formatAmount = (value: number) => value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const formatQuantity = (value: number) => value.toLocaleString('pl-PL', { maximumFractionDigits: 8 })

interface PurchaseEditorProps {
  entry: WatchlistEntry
  quote?: AssetPrice
  dividends?: DividendIncome[]
  fxRates: FxRatesToPln
  onClose: () => void
}

/** Lists the purchases and sales of one asset and adds, changes or removes them. */
export default function PurchaseEditor({ entry, quote, fxRates, dividends = [], onClose }: PurchaseEditorProps) {
  const { addToWatchlist, updateWatchlistEntry } = useStore()
  const purchases = entryPurchases(entry)
  const sales = entry.sales ?? []
  const held = heldPurchases(entry).reduce((sum, item) => sum + item.quantity, 0)
  const today = localDay()
  const [side, setSide] = useState<Side>('purchase')
  const [editing, setEditing] = useState<Purchase | null>(null)
  const words = WORDS[side]
  const [date, setDate] = useState(today)
  const [quantityText, setQuantityText] = useState('')
  // Undefined means "use the market value of that day".
  const [priceText, setPriceText] = useState<string>()
  const [fxText, setFxText] = useState<string>()
  const [feeText, setFeeText] = useState('')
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
    setFeeText('')
    setPriceText(undefined)
    setFxText(undefined)
    setError(null)
  }

  /** Adds `item`, puts it in the place of `original`, or removes `original` when there is no item. */
  const store = (of: Side, original: Purchase | null, item?: Sale) => {
    const taken = symbolTaken(useStore.getState().watchlist, entry.symbol, entry.type)
    if (taken) return setError(taken)
    // Another tab or the cloud may have changed the list since it was drawn.
    const latest = useStore.getState().watchlist.find(other => other.symbol === entry.symbol) ?? entry
    const change = <T extends Purchase>(items: T[], changed: T | undefined) => {
      if (!original) return changed ? [...items, changed] : items
      const index = items.findIndex(other => sameTransaction(other, original))
      return index < 0 ? null : items.flatMap((other, i) => i !== index ? other : changed ?? [])
    }
    const nextPurchases = of === 'purchase' ? change(entryPurchases(latest), item) : entryPurchases(latest)
    const nextSales = of === 'sale' ? change(latest.sales ?? [], item) : latest.sales ?? []
    if (!nextPurchases || !nextSales) return setError('Tej transakcji już nie ma na liście: zmieniła ją inna karta lub inne urządzenie. Nic nie zapisano.')
    if (!matchSales(nextPurchases, nextSales)) return setError('Sprzedaż nie może być większa niż liczba sztuk posiadanych w tym dniu.')
    if (!addToWatchlist({ symbol: entry.symbol, name: entry.name, type: entry.type })) return
    // Asks the browser not to clear this site's data when it runs out of space.
    void navigator.storage?.persist?.().catch(() => undefined)
    const known = isQuoteCurrency(currency) && quote?.quality !== 'demo' ? currency : latest.currency
    updateWatchlistEntry(entry, { ...transactionFields(nextPurchases, nextSales), currency: nextPurchases.length ? known : undefined })
    reset()
  }
  const remove = (of: Side, item: Purchase) => {
    const what = `${WORDS[of].accusative}${item.date ? ` z dnia ${formatDay(item.date)}` : ' bez daty'}: ${formatQuantity(item.quantity)} × ${formatPrice(item.price)}`
    if (window.confirm(`Usunąć ${what}?`)) store(of, item)
  }

  const save = () => {
    const quantity = parseFloat(quantityText)
    const price = parseFloat(shownPrice)
    const fee = feeText === '' ? 0 : parseFloat(feeText)
    const fxToPln = currency === 'PLN' ? 1 : parseFloat(shownFx)
    if (!validDate) return setError(`Podaj datę ${words.genitive}, nie późniejszą niż dzisiaj.`)
    if (!isPositiveFinite(quantity)) return setError('Podaj dodatnią ilość.')
    if (!isPositiveFinite(price)) return setError(`Podaj dodatnią cenę ${words.genitive}.`)
    if (!isPositiveFinite(fxToPln)) return setError(`Podaj dodatni kurs ${words.genitive} do PLN.`)
    if (!(fee >= 0)) return setError('Prowizja nie może być ujemna.')
    const saved: Sale = { date, quantity, price, fxToPln, ...(fee ? { fee } : {}), ratesToPln: { ...(editing?.date === date ? editing.ratesToPln : {}), ...(usd ? { USD: usd } : {}), ...(eur ? { EUR: eur } : {}) } }
    store(side, editing, saved)
  }

  const edit = (of: Side, item: Purchase) => {
    setSide(of)
    setEditing(item)
    setDate(item.date ?? '')
    setQuantityText(String(item.quantity))
    setPriceText(String(item.price))
    setFeeText(item.fee?.toString() ?? '')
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

  const row = (of: Side, item: Purchase, i: number) => {
    const change = of === 'purchase' && isUsableQuote(quote) ? (quote.price / item.price - 1) * 100 : undefined
    const label = `${WORDS[of].accusative} ${i + 1}`
    return (
      <li key={`${of}-${i}`} className={clsx('flex items-center gap-2 border-b border-line py-1.5', side === of && editing && sameTransaction(item, editing) && 'font-medium')}>
        <span className={clsx('w-[84px] shrink-0', !item.date && 'text-warn')}>{item.date ? formatDay(item.date) : 'Bez daty'}</span>
        <span className="num min-w-0 flex-1">{of === 'sale' && 'Sprzedaż '}{formatQuantity(item.quantity)} × {formatPrice(item.price)}{item.fee ? <span className="text-muted"> · prowizja {formatAmount(item.fee)}</span> : null}</span>
        {change !== undefined && <span title={`Zmiana ceny w ${currency}, bez kursu waluty`} className={clsx('num', change >= 0 ? 'text-up' : 'text-down')}>{formatPercent(change, 1)}</span>}
        <span className="-my-1.5 -mr-2 flex shrink-0">
          <button type="button" onClick={() => edit(of, item)} aria-label={`Edytuj ${label}`} className="h-8 w-8 text-muted hover:text-accent">✎</button>
          <button type="button" onClick={() => remove(of, item)} aria-label={`Usuń ${label}`} className="h-8 w-8 text-muted hover:text-down">✕</button>
        </span>
      </li>
    )
  }

  return (
    <form noValidate onSubmit={event => { event.preventDefault(); save() }} className="flex flex-col gap-3 border-t border-line bg-hover p-4">
      <div className="font-medium">Transakcje — {entry.name}</div>
      {purchases.length > 0 && (
        <ul aria-label="Zapisane transakcje" className="flex flex-col text-xs">
          {purchases.map((item, i) => row('purchase', item, i))}
          {sales.map((item, i) => row('sale', item, i))}
          {dividends.map(item => (
            <li key={item.date} className="flex items-center gap-2 border-b border-line py-1.5" title="Dzień, od którego kupujący nie dostaje już dywidendy. Wypłata jest później.">
              <span className="w-[84px] shrink-0">{formatDay(item.date)}</span>
              <span className="num flex-1">Dywidenda {formatQuantity(item.quantity)} × {formatAmount(item.perShare)}</span>
            </li>
          ))}
        </ul>
      )}
      {(held > 0 || side === 'sale') && (
        <div role="group" aria-label="Rodzaj transakcji" className="flex items-center gap-1">
          {(['purchase', 'sale'] as const).map(id => (
            <button key={id} type="button" aria-pressed={side === id} onClick={() => { reset(); setSide(id) }} className={clsx('chip', side === id && 'chip-on')}>{id === 'purchase' ? 'Kupno' : 'Sprzedaż'}</button>
          ))}
          {side === 'sale' && editing === null && held > 0 && (
            <button type="button" onClick={() => { setQuantityText(String(held)); setError(null) }} className="ml-auto text-xs text-accent hover:underline">Wszystkie: {formatQuantity(held)}</button>
          )}
        </div>
      )}
      <div className="flex gap-3">
        <label className="min-w-0 flex-1 text-xs text-muted">
          <span className="mb-1 block">Data {words.genitive}</span>
          <input
            type="date" aria-label={`Data ${words.genitive}`} min={FIRST_DAY} max={today} className="field" value={date}
            onChange={event => { setDate(event.target.value); setFxText(undefined); setError(null) }}
          />
        </label>
        {field('Ilość', quantityText, setQuantityText)}
      </div>
      <div className="flex items-end gap-3">
        {field(`Cena za sztukę${currency ? ` (${currency})` : ''}`, shownPrice, setPriceText)}
        {currency !== 'PLN' && field(`Kurs ${currency ?? 'waluty'}/PLN`, shownFx, setFxText, `Kurs ${words.genitive} do PLN`)}
        {field(`Prowizja${currency ? ` (${currency})` : ''}`, feeText, setFeeText, 'Prowizja')}
      </div>
      <p className="text-xs text-muted">
        {isLoading ? 'Szukam ceny z tego dnia…'
          : past && closes && marketPrice === undefined && priceText === undefined ? `Brak ceny z tego dnia. Wpisz ją z potwierdzenia ${words.genitive}.`
            : `Podpowiadam cenę i kurs z dnia ${words.genitive}. Możesz wpisać własne.`}
        {past && ' Ceny uwzględniają późniejsze podziały akcji.'}
        {side === 'sale' && ' Najpierw sprzedają się sztuki kupione najwcześniej (FIFO).'}
      </p>
      {currency && !isQuoteCurrency(currency) && <p className="text-xs text-warn">Wycena w walucie {currency} jest niedostępna.</p>}
      {error && <p role="alert" className="text-xs text-down">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary flex-1">{editing === null ? `Dodaj ${words.accusative}` : 'Zapisz zmiany'}</button>
        {editing !== null && <button type="button" onClick={reset} className="btn">Anuluj</button>}
        <button type="button" onClick={onClose} className="btn">Zamknij</button>
      </div>
    </form>
  )
}
