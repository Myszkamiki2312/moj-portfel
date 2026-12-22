'use client'
import { formatPercent } from '@/lib/utils/formatters'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import Chips from '@/components/ui/Chips'
import { MARKET_GROUPS } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { fetcher } from '@/lib/utils/fetcher'
import { getNyseSession, type NyseSession } from '@/lib/utils/marketHours'
import type { AssetPrice } from '@/types'

const SESSION_LABELS: Record<NyseSession, string> = {
  open: 'Giełda NYSE otwarta',
  'pre-market': 'NYSE przed sesją',
  'after-hours': 'NYSE po sesji',
  closed: 'Giełda NYSE zamknięta',
  holiday: 'NYSE nieczynna (święto)',
}

const COINS = [
  { symbol: 'BTC', name: 'Bitcoin' }, { symbol: 'ETH', name: 'Ethereum' }, { symbol: 'SOL', name: 'Solana' },
  { symbol: 'XRP', name: 'XRP' }, { symbol: 'ADA', name: 'Cardano' }, { symbol: 'DOGE', name: 'Dogecoin' },
]

const GROUPS: { id: string; label: string; type: AssetPrice['type']; items: { symbol: string; name: string }[] }[] = [
  ...MARKET_GROUPS.map(group => ({ ...group, type: 'stock' as const })),
  { id: 'crypto', label: 'Krypto', type: 'crypto', items: COINS },
]

export default function MarketStrip() {
  const [groupId, setGroupId] = useState('pl')
  const group = GROUPS.find(candidate => candidate.id === groupId) ?? GROUPS[0]
  const setSelectedSymbol = useStore(state => state.setSelectedSymbol)
  const selectedSymbol = useStore(state => state.selectedSymbol)
  const { data: quotes, error } = useSWR<AssetPrice[]>(
    `/api/prices?symbols=${group.items.map(item => `${encodeURIComponent(item.symbol)}:${group.type}`).join(',')}`,
    fetcher,
    { refreshInterval: 60_000, revalidateOnFocus: false }
  )
  // Set after mount: the server renders this page at build time.
  const [session, setSession] = useState<NyseSession>()
  useEffect(() => {
    const update = () => setSession(getNyseSession())
    update()
    const timer = setInterval(update, 5000)
    return () => clearInterval(timer)
  }, [])

  return (
    <section aria-label="Rynki">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Chips label="Rynek" options={GROUPS} value={group.id} onChange={setGroupId} />
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {session && <span className="flex items-center gap-1.5"><span className={clsx('h-2 w-2 rounded-full', session === 'open' ? 'bg-up' : 'bg-muted')} />{SESSION_LABELS[session]}</span>}
          {quotes?.some(quote => quote.quality === 'delayed') && <span>· Notowania mogą być opóźnione</span>}
          {error && <span role="status" className="text-warn">· Nie udało się odświeżyć notowań</span>}
        </div>
      </div>
      <div className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1">
        {group.items.map(item => {
          const quote = quotes?.find(candidate => candidate.symbol === item.symbol)
          const up = (quote?.changePercent24h ?? 0) >= 0
          const digits = !quote ? 2 : quote.price < 10 ? 4 : 2
          return (
            <button
              key={item.symbol}
              type="button"
              title={quote?.source}
              aria-current={selectedSymbol === item.symbol || undefined}
              onClick={() => setSelectedSymbol(item.symbol, group.type)}
              className={clsx('flex w-[194px] shrink-0 snap-start items-center gap-3 rounded-xl border border-line p-3 text-left transition-colors', selectedSymbol === item.symbol ? 'bg-accent-soft' : 'hover:bg-hover')}
            >
              <span aria-hidden="true" className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', !quote ? 'bg-hover text-muted' : up ? 'bg-up-soft text-up' : 'bg-down-soft text-down')}>
                {!quote ? '–' : up ? '↑' : '↓'}
              </span>
              <span className="min-w-0 flex-1 text-xs">
                <span className="block truncate font-medium">{item.name}</span>
                <span className="num flex justify-between gap-2">
                  <span className="text-muted">{quote ? quote.price.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : quotes ? 'Brak danych' : '…'}</span>
                  {quote && <span className={clsx('shrink-0 font-medium', up ? 'text-up' : 'text-down')}>{formatPercent(quote.changePercent24h)}</span>}
                </span>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
