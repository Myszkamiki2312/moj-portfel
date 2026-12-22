'use client'
import useSWR from 'swr'
import Card from '@/components/ui/Card'
import { formatVolume } from '@/lib/utils/formatters'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export default function MarketOverview() {
  const { data: fearGreed } = useSWR<{ value: number; label: string }>(
    '/api/fng', fetcher, { refreshInterval: 3600000, revalidateOnFocus: false }
  )
  const { data: crypto } = useSWR<{ btcDominance: number; totalMarketCapUsd: number }>(
    '/api/crypto-global', fetcher, { refreshInterval: 300000, revalidateOnFocus: false }
  )
  const mood = fearGreed?.value ?? 0
  const dominance = crypto?.btcDominance ?? 0

  return (
    <Card title="Rynek krypto">
      <dl className="flex flex-col gap-4 px-4 pb-4">
        <div>
          <div className="mb-2 flex justify-between gap-2">
            <dt className="text-muted">Strach i chciwość</dt>
            <dd className="num font-medium">{mood > 0 ? `${mood} · ${fearGreed?.label.toLowerCase()}` : '—'}</dd>
          </div>
          <Meter value={mood} />
        </div>
        <div>
          <div className="mb-2 flex justify-between gap-2">
            <dt className="text-muted">Dominacja BTC</dt>
            <dd className="num font-medium">{dominance > 0 ? `${dominance.toFixed(1).replace('.', ',')}%` : '—'}</dd>
          </div>
          <Meter value={dominance} />
        </div>
        {crypto?.totalMarketCapUsd ? (
          <div className="flex justify-between gap-2">
            <dt className="text-muted">Kapitalizacja rynku</dt>
            <dd className="num font-medium">{formatVolume(crypto.totalMarketCapUsd)} USD</dd>
          </div>
        ) : null}
      </dl>
    </Card>
  )
}

function Meter({ value }: { value: number }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden="true">
      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}
