'use client'
import useSWR from 'swr'
import Card from '@/components/ui/Card'
import { marketInstrument } from '@/lib/markets'
import { fetcher } from '@/lib/utils/fetcher'
import type { AssetDescription } from '@/types'

export default function AboutAsset({ symbol, type }: { symbol: string; type: 'stock' | 'crypto' }) {
  const { data } = useSWR<AssetDescription | null>(
    marketInstrument(symbol) ? null : `/api/about?symbol=${encodeURIComponent(symbol)}&type=${type}`,
    fetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false, errorRetryInterval: 20_000, errorRetryCount: 2 }
  )
  if (!data) return null
  return (
    <Card title={type === 'crypto' ? 'O kryptowalucie' : 'O spółce'}>
      <div className="px-4 pb-4">
        <p lang={data.language} className="leading-relaxed">{data.text}</p>
        <p className="mt-2 text-xs text-muted">
          Źródło: <a href={data.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Wikipedia{data.language === 'en' ? ' (po angielsku)' : ''}</a>, licencja{' '}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.pl" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">CC BY-SA 4.0</a>
        </p>
      </div>
    </Card>
  )
}
