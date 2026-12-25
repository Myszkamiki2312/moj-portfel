'use client'
import useSWR from 'swr'
import Card from '@/components/ui/Card'
import ChangePill from '@/components/ui/ChangePill'
import { useAssetDetails } from '@/lib/hooks/useAssetDetails'
import { marketInstrument } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { fetcher } from '@/lib/utils/fetcher'
import { formatPrice, formatVolume } from '@/lib/utils/formatters'
import type { AssetPrice } from '@/types'
import AboutAsset from './AboutAsset'
import Financials from './Financials'

const COUNTRIES = new Intl.DisplayNames('pl', { type: 'region' })
const SECTORS: Record<string, string> = {
  'Commercial Services': 'Usługi komercyjne', Communications: 'Telekomunikacja', 'Consumer Durables': 'Dobra trwałe',
  'Consumer Non-Durables': 'Dobra nietrwałe', 'Consumer Services': 'Usługi konsumenckie', 'Distribution Services': 'Dystrybucja',
  'Electronic Technology': 'Elektronika', 'Energy Minerals': 'Paliwa', Finance: 'Finanse', 'Health Services': 'Usługi medyczne',
  'Health Technology': 'Technologie medyczne', 'Industrial Services': 'Usługi przemysłowe', 'Non-Energy Minerals': 'Metale i surowce',
  'Process Industries': 'Przemysł przetwórczy', 'Producer Manufacturing': 'Produkcja przemysłowa', 'Retail Trade': 'Handel',
  'Technology Services': 'Usługi technologiczne', Transportation: 'Transport', Utilities: 'Energetyka', Government: 'Sektor publiczny', Miscellaneous: 'Różne',
}

export default function AssetDetails() {
  const symbol = useStore(state => state.selectedSymbol)
  const type = useStore(state => state.selectedType)
  const setSelectedSymbol = useStore(state => state.setSelectedSymbol)
  const { data, isLoading } = useAssetDetails(symbol, type)
  const { data: similar = [] } = useSWR<AssetPrice[]>(
    data?.related.length ? `/api/prices?symbols=${data.related.map(item => `${encodeURIComponent(item)}:${type}`).join(',')}` : null,
    fetcher,
    { revalidateOnFocus: false }
  )
  if (isLoading) return <div className="h-[220px] animate-pulse rounded-2xl bg-hover" />
  if (!data) return <p className="rounded-2xl border border-line p-4 text-muted">Dodatkowe dane o tym aktywie są teraz niedostępne.</p>

  const tradesInUnits = !marketInstrument(symbol)
  const decimal = (value: number | undefined) => value?.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const price = (value: number | undefined) => value && formatPrice(value)
  const range = (low: number | undefined, high: number | undefined) => low && high && `${formatPrice(low)} – ${formatPrice(high)}`
  const money = (value: number | undefined) => value && `${formatVolume(value)} ${data.currency ?? 'USD'}`
  const stats = ([
    ['Poprzednie zamknięcie', price(data.previousClose)],
    ['Otwarcie', price(data.open)],
    ['Zakres dzienny', range(data.dayLow, data.dayHigh)],
    ['Zakres 52 tygodni', range(data.yearLow, data.yearHigh)],
    ['Kapitalizacja', money(data.marketCap)],
    ['Wolumen', tradesInUnits && data.volume && formatVolume(data.volume)],
    ['Średni wolumen (30 dni)', tradesInUnits && data.averageVolume && formatVolume(data.averageVolume)],
    ['Cena / zysk', decimal(data.priceEarnings)],
    ['Zysk na akcję', data.earningsPerShare !== undefined && `${decimal(data.earningsPerShare)} ${data.currency ?? ''}`],
    ['Stopa dywidendy', data.dividendYield ? `${decimal(data.dividendYield)}%` : undefined],
    ['Beta (rok)', decimal(data.beta)],
    ['Najbliższe wyniki', data.nextEarnings && new Date(data.nextEarnings).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' })],
    ['Giełda', data.exchange],
    // For currencies and commodities it is only a category of the data source.
    ['Sektor', !marketInstrument(symbol) && data.sector && (SECTORS[data.sector] ?? data.sector)],
    ['Kraj', data.country && COUNTRIES.of(data.country)],
    ['Pracownicy', data.employees?.toLocaleString('pl-PL')],
  ] as [string, string | number | false | undefined][]).filter(([, value]) => value)

  return (
    <div className="flex flex-col gap-6">
      {stats.length > 0 && (
        <Card title="Kluczowe dane">
          <dl className="grid gap-x-8 px-4 pb-3 sm:grid-cols-2">
            {stats.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 border-t border-line py-2.5 text-xs">
                <dt className="text-muted">{label}</dt>
                <dd className="num text-right font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
      <AboutAsset key={`${symbol}:${type}`} symbol={symbol} type={type} />
      {(data.annual.length > 1 || data.quarterly.length > 1) && <Financials key={symbol} annual={data.annual} quarterly={data.quarterly} currency={data.currency ?? ''} />}
      {similar.length > 0 && (
        <section aria-label="Podobne aktywa">
          <h2 className="mb-3 text-base font-medium">Podobne aktywa</h2>
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {similar.map(item => (
              <button key={item.symbol} type="button" onClick={() => setSelectedSymbol(item.symbol, item.type)} className="w-[156px] shrink-0 rounded-xl border border-line p-3 text-left transition-colors hover:bg-hover">
                <span className="block text-xs text-muted">{item.symbol}</span>
                <span className="block truncate font-medium">{item.name.split(' / ')[0]}</span>
                <span className="num mb-2 mt-1 block">{formatPrice(item.price)} <span className="text-xs text-muted">{item.currency}</span></span>
                <ChangePill percent={item.changePercent24h} />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
