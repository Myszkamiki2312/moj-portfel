'use client'
import { useState } from 'react'
import useSWR from 'swr'
import Card from '@/components/ui/Card'
import Chips from '@/components/ui/Chips'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import { useStore } from '@/lib/store/useStore'
import { fetcher } from '@/lib/utils/fetcher'
import type { EarningsEvent } from '@/types'
import { MARKET_OPTIONS } from './MarketMovers'

const VISIBLE = 6

export default function EarningsCalendar() {
  const [market, setMarket] = useState<'pl' | 'us'>('pl')
  const setSelectedSymbol = useStore(state => state.setSelectedSymbol)
  const { data, error } = useSWR<EarningsEvent[]>(`/api/earnings?market=${market}`, fetcher, { revalidateOnFocus: false })

  return (
    <Card title="Wyniki spółek" action={<Chips label="Rynek" options={MARKET_OPTIONS} value={market} onChange={setMarket} />}>
      {error && !data ? <p className="px-4 pb-4 text-down">Nie udało się pobrać terminów.</p>
        : !data ? <SkeletonBlock rows={5} />
          : !data.length ? <p className="px-4 pb-4 text-muted">Brak zapowiedzianych raportów.</p> : (
            <ul>
              {data.slice(0, VISIBLE).map(event => {
                const date = new Date(event.date)
                return (
                  <li key={event.symbol} className="border-t border-line">
                    <button type="button" onClick={() => setSelectedSymbol(event.symbol, event.type)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover">
                      <span className="w-10 shrink-0 rounded-lg bg-hover py-1 text-center text-xs">
                        <span className="block text-muted">{date.toLocaleDateString('pl-PL', { month: 'short' })}</span>
                        <span className="block font-medium">{date.getDate()}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{event.name}</span>
                        <span className="block text-xs text-muted">{event.symbol}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
      <p className="border-t border-line px-4 py-2 text-xs text-muted">Terminy przewidywane, mogą się zmienić.</p>
    </Card>
  )
}
