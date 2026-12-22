'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { IChartApi } from 'lightweight-charts'
import Chips from '@/components/ui/Chips'
import { chartTheme, themeColor } from '@/lib/chart/theme'
import { useTheme } from '@/lib/hooks/useTheme'
import { closesUrl } from '@/lib/markets'
import { isQuoteCurrency, type FxRatesToPln } from '@/lib/utils/currency'
import { fetcher } from '@/lib/utils/fetcher'
import { formatCurrency, formatDay, localDay } from '@/lib/utils/formatters'
import { entryPurchases, isUsableQuote, portfolioHistory, type PortfolioPoint } from '@/lib/utils/portfolio'
import type { AssetPrice, DailyClose, PortfolioCurrency, WatchlistEntry } from '@/types'

const RANGES = [{ id: '1M', label: '1M' }, { id: '6M', label: '6M' }, { id: 'YTD', label: 'YTD' }, { id: '1R', label: '1R' }, { id: 'MAX', label: 'MAX' }] as const
type RangeId = (typeof RANGES)[number]['id']
const DAYS: Partial<Record<RangeId, number>> = { '1M': 30, '6M': 182, '1R': 365 }

function rangeStart(range: RangeId, today: string): string {
  if (range === 'YTD') return `${Number(today.slice(0, 4)) - 1}-12-31`
  const days = DAYS[range]
  return days ? new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10) : ''
}

interface PortfolioHistoryProps {
  entries: WatchlistEntry[]
  quotes: Record<string, AssetPrice>
  baseCurrency: PortfolioCurrency
  fxRates: FxRatesToPln
}

export default function PortfolioHistory({ entries, quotes, baseCurrency, fxRates }: PortfolioHistoryProps) {
  const [range, setRange] = useState<RangeId>('MAX')
  const [hovered, setHovered] = useState<PortfolioPoint | null>(null)
  const [theme] = useTheme()
  const chartRef = useRef<HTMLDivElement>(null)

  const dated = entries.filter(entry => entryPurchases(entry).some(item => item.date))
  const undated = entries.filter(entry => entryPurchases(entry).some(item => !item.date))
  const firstDay = dated.flatMap(entry => entryPurchases(entry).flatMap(item => item.date ?? [])).sort()[0]
  const year = Number(firstDay?.slice(0, 4))
  const { data, error } = useSWR<DailyClose[][]>(
    firstDay ? [
      ...['USDPLN=X', 'EURPLN=X', 'GBPPLN=X'].map(symbol => closesUrl(symbol, 'stock', year)),
      ...dated.map(entry => closesUrl(entry.symbol, entry.type, year)),
    ] : null,
    (urls: string[]) => Promise.all(urls.map(url => fetcher(url))),
    { revalidateOnFocus: false }
  )

  const history = useMemo(() => {
    if (!data) return []
    const today = localDay()
    // Today comes from the live quotes, so the chart ends at the total shown above it.
    const upToNow = (closes: DailyClose[], now: number | undefined) =>
      now ? [...closes.filter(item => item.time < today), { time: today, close: now }] : closes
    const [usd, eur, gbp, ...closes] = data
    return portfolioHistory(
      dated.flatMap((entry, i) => {
        const quote = quotes[entry.symbol]
        if (!isUsableQuote(quote) || !isQuoteCurrency(quote.currency)) return []
        return [{ currency: quote.currency, purchases: entryPurchases(entry), sales: entry.sales, closes: upToNow(closes[i] ?? [], quote.price) }]
      }),
      { USD: upToNow(usd, fxRates.USD), EUR: upToNow(eur, fxRates.EUR), GBP: upToNow(gbp, fxRates.GBP) },
      baseCurrency,
      fxRates
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `dated` follows from `entries`
  }, [data, entries, quotes, baseCurrency, fxRates])
  const points = useMemo(() => {
    const start = rangeStart(range, localDay())
    return history.filter(point => point.time >= start)
  }, [history, range])
  const drawable = points.length > 1

  useEffect(() => {
    if (!drawable || !chartRef.current) return
    const container = chartRef.current
    let chart: IChartApi | undefined
    let closed = false
    void import('lightweight-charts').then(({ createChart, ColorType, LineStyle }) => {
      if (closed) return
      const colors = chartTheme()
      chart = createChart(container, {
        autoSize: true,
        layout: { ...colors.layout, background: { type: ColorType.Solid, ...colors.layout.background }, fontFamily: getComputedStyle(container).fontFamily || 'sans-serif', fontSize: 12 },
        grid: { ...colors.grid, vertLines: { visible: false } },
        crosshair: colors.crosshair,
        localization: { locale: 'pl-PL', priceFormatter: (value: number) => Math.round(value).toLocaleString('pl-PL') },
        rightPriceScale: { borderVisible: false },
        // By default points stay half a pixel apart, which cuts off histories longer than about a year.
        timeScale: { borderVisible: false, minBarSpacing: 0.01 },
        handleScroll: false,
        handleScale: false,
      })
      const quiet = { lineWidth: 2 as const, priceLineVisible: false, lastValueVisible: false }
      chart.addAreaSeries({ ...quiet, lineColor: themeColor('series-1'), topColor: themeColor('series-1', 0.18), bottomColor: themeColor('series-1', 0) })
        .setData(points.map(({ time, value }) => ({ time, value })))
      chart.addLineSeries({ ...quiet, color: themeColor('series-2'), lineStyle: LineStyle.Dashed })
        .setData(points.map(({ time, cost }) => ({ time, value: cost })))
      chart.timeScale().fitContent()
      chart.subscribeCrosshairMove(({ logical }) => setHovered(logical === undefined ? null : points[logical] ?? null))
    })
    return () => { closed = true; chart?.remove(); setHovered(null) }
  }, [drawable, points, theme])

  if (!firstDay) return <p className="mt-3 text-xs text-muted">Podaj daty zakupu, aby zobaczyć historię wartości portfela.</p>

  const shown = hovered ?? points[points.length - 1]
  const first = points[0]
  // Money paid in during the period is not a gain.
  const gain = (point: PortfolioPoint) => point.value - point.cost + point.realized
  const result = shown && first ? gain(shown) - (range === 'MAX' ? 0 : gain(first)) : 0

  return (
    <section aria-label="Historia wartości portfela" className="mt-3">
      <Chips label="Zakres historii portfela" options={RANGES} value={range} onChange={setRange} />
      {drawable ? <>
        <dl className="num mt-2 grid grid-cols-3 gap-2 text-xs">
          <div><dt className="flex items-center gap-1.5 text-muted"><span aria-hidden="true" className="h-0.5 w-3" style={{ background: 'rgb(var(--series-1))' }} />Wartość</dt><dd className="font-medium">{formatCurrency(shown.value, baseCurrency)}</dd></div>
          <div><dt className="flex items-center gap-1.5 text-muted"><span aria-hidden="true" className="w-3 border-t-2 border-dashed" style={{ borderColor: 'rgb(var(--series-2))' }} />Koszt</dt><dd className="font-medium">{formatCurrency(shown.cost, baseCurrency)}</dd></div>
          <div title="Razem z zyskiem ze sprzedaży"><dt className="text-muted">Wynik</dt><dd className={clsx('font-medium', result >= 0 ? 'text-up' : 'text-down')}>{result >= 0 ? '+' : ''}{formatCurrency(result, baseCurrency)}</dd></div>
        </dl>
        <div ref={chartRef} className="mt-2 h-[180px]" />
        <p className="mt-1 text-xs text-muted">{formatDay(first.time)} – {formatDay(shown.time)}</p>
      </> : (
        <p className="mt-2 text-xs text-muted">
          {error ? 'Nie udało się pobrać historii cen.' : !data ? 'Wczytuję historię…'
            : history.length === 1 ? 'Wykres pojawi się od drugiego dnia po zakupie.' : 'Brak pełnej historii cen dla tego zakresu.'}
        </p>
      )}
      {undated.length > 0 && <p className="mt-1 text-xs text-warn">Wykres pomija zakupy bez daty: {undated.map(entry => entry.symbol).join(', ')}.</p>}
      {drawable && firstDay < history[0].time && Date.parse(history[0].time) - Date.parse(firstDay) > 5 * 86_400_000 && (
        <p className="mt-1 text-xs text-warn">Pełna historia cen dostępna jest dopiero od {formatDay(history[0].time)}.</p>
      )}
    </section>
  )
}
