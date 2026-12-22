import useSWR from 'swr'
import { fetcher } from '@/lib/utils/fetcher'
import type { AssetDetails } from '@/types'

export function useAssetDetails(symbol: string, type: 'stock' | 'crypto') {
  return useSWR<AssetDetails>(`/api/details?symbol=${encodeURIComponent(symbol)}&type=${type}`, fetcher, {
    refreshInterval: 300_000,
    revalidateOnFocus: false,
  })
}
