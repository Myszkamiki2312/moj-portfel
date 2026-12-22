import useSWR from 'swr'
import { fetcher } from '@/lib/utils/fetcher'
import type { NewsItem, WatchlistEntry } from '@/types'

/** News about each of the assets. One failing asset does not hide the others. */
export function useAssetNews(assets: Pick<WatchlistEntry, 'symbol' | 'type'>[]) {
  return useSWR<NewsItem[][]>(
    assets.length ? assets.map(({ symbol, type }) => `/api/asset-news?symbol=${encodeURIComponent(symbol)}&type=${type}`) : null,
    async (urls: string[]) => {
      const results = await Promise.allSettled(urls.map(url => fetcher(url)))
      const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      if (!loaded.length) throw new Error('Asset news is unavailable')
      return loaded
    },
    { refreshInterval: 600_000, revalidateOnFocus: false }
  )
}
