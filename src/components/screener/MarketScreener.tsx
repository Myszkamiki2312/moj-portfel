'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { ScreenerItem } from '@/types'
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'
import { formatPrice, formatVolume } from '@/lib/utils/formatters'
import { useStore } from '@/lib/store/useStore'
import { useWatchlistQuotes } from '@/lib/hooks/useWatchlistQuotes'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

type SortKey = keyof Pick<ScreenerItem, 'symbol' | 'price' | 'change' | 'turnover' | 'rsi' | 'volatility'>

const TREND_MAP = {
  bullish: { label: 'Wzrost', color: 'text-up' },
  bearish: { label: 'Spadek', color: 'text-down' },
  neutral: { label: 'Boczny', color: 'text-muted' },
}

export default function MarketScreener() {
  const [sort, setSort] = useState<SortKey>('turnover')
  const [dir, setDir] = useState<'asc' | 'desc'>('desc')
  const [filter, setFilter] = useState<'all' | 'stock' | 'crypto'>('all')
  const { setSelectedSymbol, selectedSymbol } = useStore(s => ({ setSelectedSymbol: s.setSelectedSymbol, selectedSymbol: s.selectedSymbol }))

  const { data = [], isLoading, error } = useSWR<ScreenerItem[]>('/api/screener', fetcher, {
    refreshInterval: 60000,
    revalidateOnFocus: false,
  })

  const handleSort = (key: SortKey) => {
    if (sort === key) setDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSort(key); setDir('desc') }
  }

  const quoteFor = useWatchlistQuotes()
  const rows = data.map(item => {
    const quote = quoteFor(item.symbol, item.type)
    if (!quote || (quote.quality === 'demo' && item.quality !== 'demo')) return item
    return { ...item, price: quote.price, change: quote.changePercent24h, currency: quote.currency, turnover: quote.turnover24h }
  })
  const sorted = rows
    .filter(item => filter === 'all' || item.type === filter)
    .sort((a, b) => {
      const av = a[sort] as number | string
      const bv = b[sort] as number | string
      const cmp = typeof av === 'number' ? av - (bv as number) : (av as string).localeCompare(bv as string)
      return dir === 'asc' ? cmp : -cmp
    })
  const hasDemoData = data.some(item => item.quality === 'demo')
  const hasDelayedData = data.some(item => item.quality === 'delayed')

  const Th = ({ k, label, right = true, title, className }: { k: SortKey; label: string; right?: boolean; title?: string; className?: string }) => (
    <th aria-sort={sort === k ? (dir === 'desc' ? 'descending' : 'ascending') : undefined} title={title} className={clsx('px-2 py-2 font-normal first:pl-4 last:pr-4', right ? 'text-right' : 'text-left', className)}>
      <button type="button" onClick={() => handleSort(k)} className={clsx('whitespace-nowrap hover:text-ink', sort === k && 'font-medium text-ink')}>
        {label}{sort === k ? (dir === 'desc' ? ' ↓' : ' ↑') : ''}
      </button>
    </th>
  )

  const message = isLoading && !sorted.length ? 'Ładowanie…'
    : error && !sorted.length ? 'Błąd ładowania danych screenera'
      : !sorted.length ? 'Brak danych dla wybranego filtra' : undefined

  return (
    <Card
      title="Porównaj aktywa"
      badge={hasDemoData ? 'Część danych demo' : hasDelayedData ? 'Opóźnione' : undefined}
      badgeColor="amber"
      action={
        <div className="flex gap-1" role="group" aria-label="Filtr aktywów">
          {(['all', 'stock', 'crypto'] as const).map(f => (
            <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f} className={clsx('chip', filter === f && 'chip-on')}>
              {f === 'all' ? 'Wszystkie' : f === 'stock' ? 'Akcje' : 'Krypto'}
            </button>
          ))}
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead className="text-xs text-muted">
            <tr>
              <Th k="symbol" label="Nazwa" right={false} />
              <Th k="price" label="Cena" />
              <Th k="change" label="Dzisiaj" />
              <Th k="turnover" label="Obrót" title="Wartość obrotu, nie liczba sztuk. Krypto: tylko giełda, z której pochodzi cena." className="max-sm:hidden" />
              <Th k="rsi" label="RSI" title="RSI(14) z zamknięć dziennych. Powyżej 70: wykupienie, poniżej 30: wyprzedanie." className="max-sm:hidden" />
              <th className="px-2 py-2 text-right font-normal max-sm:hidden">Trend</th>
              <Th k="volatility" label="Zmienność" title="Zmienność w skali roku" className="max-sm:hidden" />
            </tr>
          </thead>
          <tbody>
            {message ? (
              <tr><td colSpan={7} className={clsx('px-4 py-6 text-center', error ? 'text-down' : 'text-muted')}>{message}</td></tr>
            ) : sorted.map(item => {
              const trend = TREND_MAP[item.trend] ?? TREND_MAP.neutral
              const isSelected = item.symbol === selectedSymbol
              return (
                <tr key={item.symbol}
                    onClick={() => setSelectedSymbol(item.symbol, item.type)}
                    title={item.source}
                    className={clsx('cursor-pointer border-t border-line transition-colors', isSelected ? 'bg-accent-soft' : 'hover:bg-hover')}>
                  <td className="py-2.5 pl-4 pr-2">
                    <button type="button" className="text-left font-medium">{item.name.split(' / ')[0]}</button>
                    <div className="text-xs text-muted">{item.symbol}</div>
                  </td>
                  <td className="num whitespace-nowrap px-2 text-right">{formatPrice(item.price)} <span className="text-xs text-muted">{item.currency}</span></td>
                  <td className="px-2 text-right max-sm:pr-4"><ChangePill percent={item.change} /></td>
                  <td className="num px-2 text-right text-muted max-sm:hidden">{formatVolume(item.turnover)}</td>
                  <td className={clsx('num px-2 text-right max-sm:hidden', item.rsi > 70 ? 'text-down' : item.rsi < 30 ? 'text-up' : 'text-muted')}>{item.rsi}</td>
                  <td className={clsx('px-2 text-right max-sm:hidden', trend.color)}>{trend.label}</td>
                  <td className="num pl-2 pr-4 text-right text-muted max-sm:hidden">{String(item.volatility).replace('.', ',')}%</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
