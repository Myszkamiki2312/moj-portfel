import useSWR from 'swr'
import { marketInstrument } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { fetcher } from '@/lib/utils/fetcher'
import type { AssetPrice } from '@/types'
import { useWatchlistQuotes } from './useWatchlistQuotes'

/** The opened asset with its display name and the quote shared by the whole page. */
export function useSelectedAsset() {
  const symbol = useStore(state => state.selectedSymbol)
  const type = useStore(state => state.selectedType)
  const watched = useStore(state => state.watchlist.find(entry => entry.symbol === symbol && entry.type === type))
  const watchlistQuote = useWatchlistQuotes()(symbol, type)
  // Only an asset outside the watchlist needs its own request.
  const { data } = useSWR<AssetPrice[]>(
    watched ? null : `/api/prices?symbols=${encodeURIComponent(symbol)}:${type}`,
    fetcher,
    { refreshInterval: 30_000, revalidateOnFocus: false }
  )
  const quote = watchlistQuote ?? data?.find(candidate => candidate.symbol === symbol)
  const watchedName = watched?.name !== symbol ? watched?.name : undefined
  const name = marketInstrument(symbol)?.name ?? watchedName ?? quote?.name.split(' / ')[0] ?? symbol
  return { symbol, type, name, quote }
}
