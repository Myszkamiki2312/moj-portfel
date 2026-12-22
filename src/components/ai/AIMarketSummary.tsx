'use client'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { MarketSummary } from '@/types'
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const SENTIMENT_CONFIG = {
  bullish: { label: 'Rynek rośnie', color: 'text-up', barColor: 'bg-up' },
  bearish: { label: 'Rynek spada', color: 'text-down', barColor: 'bg-down' },
  neutral: { label: 'Rynek stabilny', color: 'text-ink', barColor: 'bg-muted' },
}

export default function AIMarketSummary() {
  const { data, isLoading, error } = useSWR<MarketSummary>('/api/ai-summary', fetcher, {
    refreshInterval: 300000,
    revalidateOnFocus: false,
  })

  const sentiment = (data?.sentiment ?? 'neutral') as keyof typeof SENTIMENT_CONFIG
  const cfg = SENTIMENT_CONFIG[sentiment] ?? SENTIMENT_CONFIG.neutral

  return (
    <Card title="Podsumowanie rynku" badge={data && !data.isDemo ? 'AI' : undefined} badgeColor="accent">
      {isLoading ? (
        <p className="px-4 pb-4 text-muted">Analizuję dane rynkowe…</p>
      ) : !data ? (
        <p className="px-4 pb-4 text-down" title={error?.message}>Nie udało się załadować podsumowania.</p>
      ) : (
        <div className="flex flex-col gap-4 px-4 pb-4">
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <span className={clsx('font-medium', cfg.color)}>{cfg.label}</span>
              <span className="num text-xs text-muted">Sentyment {data.sentimentScore}/100</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden="true">
              <div className={clsx('h-full rounded-full', cfg.barColor)} style={{ width: `${Math.max(0, Math.min(100, data.sentimentScore))}%` }} />
            </div>
          </div>
          <p className="leading-relaxed">{data.summary}</p>
          <ul className="list-disc space-y-1 pl-4 marker:text-muted">
            {(data.keyPoints ?? []).map((point, i) => <li key={i}>{point}</li>)}
          </ul>
          {data.sectors?.length > 0 && (
            <div>
              <h3 className="mb-1 text-xs text-muted">Sektory dzisiaj</h3>
              <ul>
                {data.sectors.map(sector => (
                  <li key={sector.name} title={sector.basis} className="flex items-center justify-between gap-2 py-1">
                    <span>{sector.name}</span>
                    <ChangePill percent={Number(sector.performance)} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted">
            {data.source ? `Źródło: ${data.source} · ` : ''}{new Date(data.timestamp).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>
      )}
    </Card>
  )
}
