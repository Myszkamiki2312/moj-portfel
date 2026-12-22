'use client'
import { useState } from 'react'
import useSWR from 'swr'
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'
import Chips from '@/components/ui/Chips'
import { SkeletonBlock } from '@/components/ui/Skeleton'
import { useStore } from '@/lib/store/useStore'
import { fetcher } from '@/lib/utils/fetcher'
import { formatPrice } from '@/lib/utils/formatters'
import type { MarketMovers as Movers } from '@/types'

export const MARKET_OPTIONS = [{ id: 'pl', label: 'Polska' }, { id: 'us', label: 'USA' }] as const
const LISTS = [{ id: 'gainers', label: 'Rosnące' }, { id: 'losers', label: 'Spadające' }, { id: 'active', label: 'Najaktywniejsze' }] as const

export default function MarketMovers() {
  const [market, setMarket] = useState<'pl' | 'us'>('pl')
  const [list, setList] = useState<keyof Movers>('gainers')
  const setSelectedSymbol = useStore(state => state.setSelectedSymbol)
  const { data, error } = useSWR<Movers>(`/api/movers?market=${market}`, fetcher, { refreshInterval: 120_000, revalidateOnFocus: false })
  const items = data?.[list]

  return (
    <Card title="Ruchy na rynku" action={<Chips label="Rynek" options={MARKET_OPTIONS} value={market} onChange={setMarket} />}>
      <div className="px-4 pb-3"><Chips label="Zestawienie" options={LISTS} value={list} onChange={setList} /></div>
      {error && !data ? <p className="px-4 pb-4 text-down">Nie udało się pobrać zestawienia.</p>
        : !items ? <SkeletonBlock rows={5} />
          : !items.length ? <p className="px-4 pb-4 text-muted">Brak spółek w tym zestawieniu.</p> : (
            <ul>
              {items.map(item => (
                <li key={item.symbol} className="border-t border-line">
                  <button type="button" onClick={() => setSelectedSymbol(item.symbol, item.type)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-hover">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{item.name}</span>
                      <span className="block text-xs text-muted">{item.symbol}</span>
                    </span>
                    <span className="num whitespace-nowrap">{formatPrice(item.price)} <span className="text-xs text-muted">{item.currency}</span></span>
                    <span className="w-[80px] shrink-0 text-right"><ChangePill percent={item.changePercent} /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
    </Card>
  )
}
