import { useEffect, useMemo } from 'react'
import useSWR from 'swr'
import { closesUrl } from '@/lib/markets'
import type { FxRatesToPln } from '@/lib/utils/currency'
import { fetcher } from '@/lib/utils/fetcher'
import { localDay } from '@/lib/utils/formatters'
import { entryCurrency, entryPurchases, isUsableQuote, type FxHistory, type PortfolioHolding } from '@/lib/utils/portfolio'
import type { AssetPrice, DailyClose, WatchlistEntry } from '@/types'

const RETRY_MS = 60_000

/** Today comes from the live quotes, so a chart ends at the totals shown above it. */
export function upToNow(closes: DailyClose[], now: number | undefined): DailyClose[] {
  const today = localDay()
  return now ? [...closes.filter(item => item.time < today), { ...closes.find(item => item.time === today), time: today, close: now }] : closes
}

const NOTHING: { holdings: (PortfolioHolding & { symbol: string })[]; fx: FxHistory; failed: string[] } = { holdings: [], fx: {}, failed: [] }

/** Currency rates are needed for everything, so their failure fails the whole download; a failed asset is null. */
async function loadCloses([fxUrls, assetUrls]: [string[], string[]]): Promise<{ fx: DailyClose[][]; assets: (DailyClose[] | null)[] }> {
  const [fx, assets] = await Promise.all([
    Promise.all(fxUrls.map(url => fetcher(url))),
    Promise.all(assetUrls.map(url => fetcher(url).catch(() => null))),
  ])
  return { fx, assets }
}

/**
 * Transactions of the entries with the daily prices, dividends and currency rates since the first dated purchase.
 * `failed` names the symbols whose prices could not be downloaded; they are missing from `holdings` and retried every minute.
 */
export function usePortfolioHoldings(entries: WatchlistEntry[], quotes: Record<string, AssetPrice>, fxRates: FxRatesToPln) {
  const dated = entries.filter(entry => entryPurchases(entry).some(item => item.date))
  const firstDay = dated.flatMap(entry => entryPurchases(entry).flatMap(item => item.date ?? [])).sort()[0]
  const year = Number(firstDay?.slice(0, 4))
  const { data, error, mutate } = useSWR(
    firstDay ? [
      ['USDPLN=X', 'EURPLN=X', 'GBPPLN=X'].map(symbol => closesUrl(symbol, 'stock', year)),
      dated.map(entry => closesUrl(entry.symbol, entry.type, year)),
    ] as [string[], string[]] : null,
    loadCloses,
    { revalidateOnFocus: false }
  )

  const loaded = useMemo(() => {
    if (!data) return NOTHING
    const [usd, eur, gbp] = data.fx
    return {
      holdings: dated.flatMap((entry, i) => {
        const quote = quotes[entry.symbol]
        const currency = entryCurrency(entry, quote)
        const closes = data.assets[i]
        if (!currency || !closes) return []
        return [{ symbol: entry.symbol, currency, purchases: entryPurchases(entry), sales: entry.sales, closes: upToNow(closes, isUsableQuote(quote) ? quote.price : undefined) }]
      }),
      fx: { USD: upToNow(usd, fxRates.USD), EUR: upToNow(eur, fxRates.EUR), GBP: upToNow(gbp, fxRates.GBP) },
      // An asset without a known currency is left out of every total, so nothing waits for its prices.
      failed: dated.flatMap((entry, i) => data.assets[i] === null && entryCurrency(entry, quotes[entry.symbol]) ? [entry.symbol] : []),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `dated` follows from `entries`
  }, [data, entries, quotes, fxRates])

  // A timer of its own: SWR reads a changing refreshInterval only when its options change.
  const incomplete = Boolean(error) || loaded.failed.length > 0
  useEffect(() => {
    if (!incomplete) return
    const timer = setInterval(() => void mutate(), RETRY_MS)
    return () => clearInterval(timer)
  }, [incomplete, mutate])

  return { ...loaded, firstDay, loading: !data, error }
}

export type PortfolioHoldings = ReturnType<typeof usePortfolioHoldings>
