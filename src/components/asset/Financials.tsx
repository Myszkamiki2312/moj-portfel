'use client'
import { useState } from 'react'
import { clsx } from 'clsx'
import Card from '@/components/ui/Card'
import Chips from '@/components/ui/Chips'
import { formatVolume } from '@/lib/utils/formatters'
import type { FinancialPeriod } from '@/types'

const PLOT_HEIGHT = 160
const SERIES = [
  { key: 'revenue', label: 'Przychody', color: 'rgb(var(--series-1))' },
  { key: 'netIncome', label: 'Zysk netto', color: 'rgb(var(--series-2))' },
] as const

export default function Financials({ annual, quarterly, currency }: { annual: FinancialPeriod[]; quarterly: FinancialPeriod[]; currency: string }) {
  const [view, setView] = useState<'quarterly' | 'annual'>(quarterly.length > 1 ? 'quarterly' : 'annual')
  const [hovered, setHovered] = useState<number | null>(null)
  const periods = view === 'annual' ? annual : quarterly
  const options = ([{ id: 'quarterly', label: 'Kwartalnie' }, { id: 'annual', label: 'Rocznie' }] as const)
    .filter(option => (option.id === 'annual' ? annual : quarterly).length > 1)

  const values = periods.flatMap(period => [period.revenue, period.netIncome])
  const top = Math.max(0, ...values)
  const bottom = Math.min(0, ...values)
  const scale = PLOT_HEIGHT / (top - bottom || 1)
  const margin = (period: FinancialPeriod) => period.revenue > 0 ? `${(period.netIncome / period.revenue * 100).toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : '—'

  return (
    <Card title="Wyniki finansowe" badge={currency} action={<Chips label="Okres" options={options} value={view} onChange={id => { setView(id); setHovered(null) }} />}>
      <ul className="mb-4 flex gap-4 px-4 text-xs text-muted" aria-label="Legenda">
        {SERIES.map(series => (
          <li key={series.key} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: series.color }} />{series.label}</li>
        ))}
      </ul>
      {/* Bars and table share the columns, so they scroll together on a phone. */}
      <div className="overflow-x-auto px-4 pb-2">
        <div className="min-w-[520px]">
          {/* The table below carries the same numbers for screen readers. */}
          <div aria-hidden="true" className="relative ml-24" style={{ height: PLOT_HEIGHT }} onMouseLeave={() => setHovered(null)}>
            <div className="absolute inset-x-0 h-px bg-line" style={{ top: top * scale }} />
            <div className="absolute inset-0 flex">
              {periods.map((period, i) => (
                <div key={period.label} onMouseEnter={() => setHovered(i)} className={clsx('relative flex-1 rounded-lg', hovered === i && 'bg-hover')}>
                  {SERIES.map((series, column) => {
                    const value = period[series.key]
                    return (
                      <div
                        key={series.key}
                        className={clsx('absolute w-6 max-w-[40%]', value >= 0 ? 'rounded-t' : 'rounded-b')}
                        style={{
                          background: series.color,
                          height: Math.max(1, Math.abs(value) * scale),
                          top: (top - Math.max(0, value)) * scale,
                          // A 2px gap keeps neighbouring bars apart.
                          ...(column === 0 ? { right: 'calc(50% + 1px)' } : { left: 'calc(50% + 1px)' }),
                        }}
                      />
                    )
                  })}
                  {hovered === i && (
                    <div className={clsx('pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-line bg-page px-3 py-2 text-xs shadow-lg', i < periods.length / 2 ? 'left-full' : 'right-full')}>
                      <div className="mb-1 font-medium">{period.label}</div>
                      {SERIES.map(series => <div key={series.key} className="num">{series.label}: {formatVolume(period[series.key])} {currency}</div>)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <table className="num w-full table-fixed text-xs">
            <thead className="text-muted">
              <tr>
                <th className="w-24"><span className="sr-only">Pozycja</span></th>
                {periods.map(period => <th key={period.label} scope="col" className="px-1 py-2 text-center font-normal">{period.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {([
                ['Przychody', (period: FinancialPeriod) => formatVolume(period.revenue)],
                ['Zysk netto', (period: FinancialPeriod) => formatVolume(period.netIncome)],
                ['Marża netto', margin],
              ] as const).map(([label, format]) => (
                <tr key={label} className="border-t border-line">
                  <th scope="row" className="text-left font-normal text-muted">{label}</th>
                  {periods.map(period => (
                    <td key={period.label} className="px-1 py-2 text-center font-medium">{format(period)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  )
}
