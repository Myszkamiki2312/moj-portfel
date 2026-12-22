'use client'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { getNyseSession, type NyseSession } from '@/lib/utils/marketHours'
import type { MarketIndex } from '@/types'

const SESSION_LABELS: Record<NyseSession, string> = {
  open: 'Giełda NYSE otwarta',
  'pre-market': 'NYSE przed sesją',
  'after-hours': 'NYSE po sesji',
  closed: 'Giełda NYSE zamknięta',
  holiday: 'NYSE nieczynna (święto)',
}

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export default function MarketStrip() {
  const { data: indices = [], error } = useSWR<MarketIndex[]>('/api/indices', fetcher, { refreshInterval: 60000, revalidateOnFocus: false })
  // Set after mount: the server renders this page at build time.
  const [session, setSession] = useState<NyseSession>()
  useEffect(() => {
    const update = () => setSession(getNyseSession())
    update()
    const timer = setInterval(update, 5000)
    return () => clearInterval(timer)
  }, [])

  const quality = indices.some(index => index.quality === 'demo') ? 'Część danych to demo'
    : indices.some(index => index.quality === 'delayed') ? 'Notowania mogą być opóźnione' : undefined

  return (
    <section aria-label="Rynki">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 text-xs text-muted">
        {session && <span className="flex items-center gap-1.5"><span className={clsx('h-2 w-2 rounded-full', session === 'open' ? 'bg-up' : 'bg-muted')} />{SESSION_LABELS[session]}</span>}
        {quality && <span>· {quality}</span>}
        {error && <span role="status" className="text-warn">· Nie udało się odświeżyć indeksów</span>}
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1" tabIndex={0} role="group" aria-label="Indeksy, waluty i surowce">
        {!indices.length && !error && Array.from({ length: 7 }, (_, i) => <div key={i} className="h-[58px] w-[192px] shrink-0 animate-pulse rounded-xl bg-hover" />)}
        {indices.map(index => {
          const known = Number.isFinite(index.value) && Number.isFinite(index.pct)
          const up = index.pct >= 0
          const digits = index.value < 10 ? 4 : 2
          return (
            <div
              key={index.symbol}
              title={`${index.source ?? 'Nieznane źródło'}${index.lastUpdated ? ` · ${new Date(index.lastUpdated).toLocaleTimeString('pl-PL')}` : ''}`}
              className="flex w-[192px] shrink-0 snap-start items-center gap-3 rounded-xl border border-line p-3"
            >
              <span aria-hidden="true" className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', !known ? 'bg-hover text-muted' : up ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}>
                {!known ? '–' : up ? '↑' : '↓'}
              </span>
              <div className="min-w-0 flex-1 text-xs">
                <div className="truncate font-medium">{index.name}</div>
                <div className="flex justify-between gap-2">
                  <span className="num text-muted">{known ? index.value.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—'}</span>
                  {known && <span className={clsx('num shrink-0 font-medium', up ? 'text-up' : 'text-down')}>{up ? '+' : '−'}{Math.abs(index.pct).toFixed(2)}%</span>}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
