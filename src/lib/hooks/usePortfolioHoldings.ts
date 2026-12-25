import { useMemo } from 'react'
import useSWR from 'swr'
import { closesUrl } from '@/lib/markets'
import { isQuoteCurrency, type FxRatesToPln } from '@/lib/utils/currency'
import { fetcher } from '@/lib/utils/fetcher'
import { localDay } from '@/lib/utils/formatters'
import { entryPurchases, isUsableQuote, type FxHistory, type PortfolioHolding } from '@/lib/utils/portfolio'
import type { AssetPrice, DailyClose, WatchlistEntry } from '@/types'

/** Today comes from the live quotes, so a chart ends at the totals shown above it. */
export function upToNow(closes: DailyClose[], now: number | undefined): DailyClose[] {
  const today = localDay()
  return now ? [...closes.filter(item => item.time < today), { ...closes.find(item => item.time === today), time: today, close: now }] : closes
}

const NOTHING: { holdings: (PortfolioHolding & { symbol: string })[]; fx: FxHistory } = { holdings: [], fx: {} }

/** Transactions of the entries with the daily prices, dividends and currency rates since the first dated purchase. */
export function usePortfolioHoldings(entries: WatchlistEntry[], quotes: Record<string, AssetPrice>, fxRates: FxRatesToPln) {
  const dated = entries.filter(entry => entryPurchases(entry).some(item => item.date))
  const firstDay = dated.flatMap(entry => entryPurchases(entry).flatMap(item => item.date ?? [])).sort()[0]
  const year = Number(firstDay?.slice(0, 4))
  const { data, error } = useSWR<DailyClose[][]>(
    firstDay ? [
      ...['USDPLN=X', 'EURPLN=X', 'GBPPLN=X'].map(symbol => closesUrl(symbol, 'stock', year)),
      ...dated.map(entry => closesUrl(entry.symbol, entry.type, year)),
    ] : null,
    (urls: string[]) => Promise.all(urls.map(url => fetcher(url))),
    { revalidateOnFocus: false }
  )

  const loaded = useMemo(() => {
    if (!data) return NOTHING
    const [usd, eur, gbp, ...closes] = data
    return {
      holdings: dated.flatMap((entry, i) => {
        const quote = quotes[entry.symbol]
        if (!isUsableQuote(quote) || !isQuoteCurrency(quote.currency)) return []
        return [{ symbol: entry.symbol, currency: quote.currency, purchases: entryPurchases(entry), sales: entry.sales, closes: upToNow(closes[i] ?? [], quote.price) }]
      }),
      fx: { USD: upToNow(usd, fxRates.USD), EUR: upToNow(eur, fxRates.EUR), GBP: upToNow(gbp, fxRates.GBP) },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `dated` follows from `entries`
  }, [data, entries, quotes, fxRates])

  return { ...loaded, firstDay, loading: !data, error }
}
