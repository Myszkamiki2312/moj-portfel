import { useMemo } from 'react'
import useSWR from 'swr'
import { useStore } from '@/lib/store/useStore'
import type { AssetPrice } from '@/types'
import { displayWatchlistPrices, fetchWatchlistPrices, type WatchlistPricesError, watchlistPricesKey } from '@/lib/utils/watchlistPrices'

type QuoteLookup = (symbol: string, type: AssetPrice['type']) => AssetPrice | undefined

/**
 * Reads the quotes Watchlist and Ticker already poll (same SWR key), so every
 * panel shows one price per symbol. Those two own the refresh interval.
 */
export function useWatchlistQuotes(): QuoteLookup {
  const watchlist = useStore(state => state.watchlist)
  const { data, error } = useSWR<AssetPrice[], WatchlistPricesError>(
    watchlistPricesKey(watchlist),
    fetchWatchlistPrices,
    { revalidateOnFocus: false, keepPreviousData: true }
  )

  return useMemo(() => {
    const quotes = displayWatchlistPrices(data, error)
    return (symbol, type) => quotes.find(quote => quote.symbol === symbol && quote.type === type)
  }, [data, error])
}
