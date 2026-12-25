'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import type { IChartApi } from 'lightweight-charts'
import useSWR from 'swr'
import Chips from '@/components/ui/Chips'
import { chartTheme, themeColor } from '@/lib/chart/theme'
import { upToNow, type PortfolioHoldings } from '@/lib/hooks/usePortfolioHoldings'
import { useTheme } from '@/lib/hooks/useTheme'
import { closesUrl } from '@/lib/markets'
import type { FxRatesToPln } from '@/lib/utils/currency'
import { fetcher } from '@/lib/utils/fetcher'
import { formatCurrency, formatDay, localDay } from '@/lib/utils/formatters'
import { entryPurchases, historyRange, isUsableQuote, marketComparison, portfolioHistory, totalGain } from '@/lib/utils/portfolio'
import type { AssetPrice, DailyClose, PortfolioCurrency, WatchlistEntry } from '@/types'

const RANGES = [{ id: '1M', label: '1M' }, { id: '6M', label: '6M' }, { id: 'YTD', label: 'YTD' }, { id: '1R', label: '1R' }, { id: 'MAX', label: 'MAX' }] as const
type RangeId = (typeof RANGES)[number]['id']
const DAYS: Partial<Record<RangeId, number>> = { '1M': 30, '6M': 182, '1R': 365 }

// Versions with dividends, because the result of the portfolio counts them too.
const MARKETS = [
  { id: 'ETFBW20TR.WA', label: 'WIG20', currency: 'PLN', about: 'ETF na WIG20 z dywidendami, po kosztach funduszu' },
  { id: '^SP500TR', label: 'S&P 500', currency: 'USD', about: 'Indeks S&P 500 z dywidendami, bez kosztów, po kursie dolara z danego dnia' },
] as const
type MarketId = (typeof MARKETS)[number]['id']

function rangeStart(range: RangeId, today: string): string {
  if (range === 'YTD') return `${Number(today.slice(0, 4)) - 1}-12-31`
  const days = DAYS[range]
  return days ? new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10) : ''
}

interface PortfolioHistoryProps {
  entries: WatchlistEntry[]
  /** Prices and rates of the same entries. */
  data: PortfolioHoldings
  baseCurrency: PortfolioCurrency
  fxRates: FxRatesToPln
}

export default function PortfolioHistory({ entries, data, baseCurrency, fxRates }: PortfolioHistoryProps) {
  const [range, setRange] = useState<RangeId>('MAX')
  const [hovered, setHovered] = useState<number | null>(null)
  const [marketId, setMarketId] = useState<MarketId>('ETFBW20TR.WA')
  const [theme] = useTheme()
  const chartRef = useRef<HTMLDivElement>(null)

  const undated = entries.filter(entry => entryPurchases(entry).some(item => !item.date))
  const { holdings, fx, failed, firstDay, loading, error } = data
  // A total without a failed asset would look like a loss.
  const history = useMemo(() => failed.length ? [] : portfolioHistory(holdings, fx, baseCurrency, fxRates), [failed, holdings, fx, baseCurrency, fxRates])
  const { points, fromStart } = useMemo(() => historyRange(history, rangeStart(range, localDay()), firstDay ?? ''), [history, range, firstDay])
  const drawable = points.length > 1

  const market = MARKETS.find(item => item.id === marketId)!
  const { data: marketData, error: marketError } = useSWR<[DailyClose[], AssetPrice[]]>(
    firstDay ? [closesUrl(marketId, 'stock', Number(firstDay.slice(0, 4))), `/api/prices?symbols=${encodeURIComponent(marketId)}:stock`] : null,
    (urls: string[]) => Promise.all(urls.map(url => fetcher(url))) as Promise<[DailyClose[], AssetPrice[]]>,
    { refreshInterval: 60_000, revalidateOnFocus: false }
  )
  const comparison = useMemo(() => {
    if (!marketData) return null
    const [closes, [quote]] = marketData
    return marketComparison(points, { currency: market.currency, closes: upToNow(closes, isUsableQuote(quote) ? quote.price : undefined) }, fx, baseCurrency, fromStart)
  }, [marketData, points, fromStart, market, fx, baseCurrency])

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
      if (comparison) {
        chart.addLineSeries({ ...quiet, color: themeColor('series-3') })
          .setData(points.map(({ time }, i) => ({ time, value: comparison[i].value })))
      }
      chart.timeScale().fitContent()
      chart.subscribeCrosshairMove(({ logical }) => setHovered(logical !== undefined && points[logical] ? logical : null))
    })
    return () => { closed = true; chart?.remove(); setHovered(null) }
  }, [drawable, points, comparison, theme])

  if (!firstDay) return <p className="mt-3 text-xs text-muted">Podaj daty zakupu, aby zobaczyć historię wartości portfela.</p>

  const position = hovered !== null && points[hovered] ? hovered : points.length - 1
  const shown = points[position]
  const first = points[0]
  const result = shown && first ? totalGain(shown) - (fromStart ? 0 : totalGain(first)) : 0
  const marketGain = comparison?.[position]?.gain
  const lead = marketGain === undefined ? 0 : result - marketGain

  return (
    <section aria-label="Historia wartości portfela" className="mt-3">
      <Chips label="Zakres historii portfela" options={RANGES} value={range} onChange={setRange} />
      {drawable ? <>
        <dl className="num mt-2 grid grid-cols-3 gap-2 text-xs">
          <div><dt className="flex items-center gap-1.5 text-muted"><span aria-hidden="true" className="h-0.5 w-3" style={{ background: 'rgb(var(--series-1))' }} />Wartość</dt><dd className="font-medium">{formatCurrency(shown.value, baseCurrency)}</dd></div>
          <div><dt className="flex items-center gap-1.5 text-muted"><span aria-hidden="true" className="w-3 border-t-2 border-dashed" style={{ borderColor: 'rgb(var(--series-2))' }} />Koszt</dt><dd className="font-medium">{formatCurrency(shown.cost, baseCurrency)}</dd></div>
          <div title="Razem z zyskiem ze sprzedaży i dywidendami"><dt className="text-muted">Wynik</dt><dd className={clsx('font-medium', result >= 0 ? 'text-up' : 'text-down')}>{result >= 0 ? '+' : ''}{formatCurrency(result, baseCurrency)}</dd></div>
        </dl>
        <div ref={chartRef} className="mt-2 h-[180px]" />
        <p className="mt-1 text-xs text-muted">{formatDay(first.time)} – {formatDay(shown.time)}</p>
        <div className="mt-3 flex items-center justify-between gap-2 text-xs">
          <span className="text-muted">Porównaj z</span>
          <Chips label="Porównanie z rynkiem" options={MARKETS} value={marketId} onChange={setMarketId} />
        </div>
        {marketGain !== undefined ? (
          <dl className="num mt-1 flex flex-col gap-1 text-xs">
            <div className="flex justify-between gap-2" title={market.about}>
              <dt className="flex items-center gap-1.5 text-muted"><span aria-hidden="true" className="h-0.5 w-3" style={{ background: 'rgb(var(--series-3))' }} />Te same wpłaty w {market.label}</dt>
              <dd className={clsx('font-medium', marketGain >= 0 ? 'text-up' : 'text-down')}>{marketGain >= 0 ? '+' : ''}{formatCurrency(marketGain, baseCurrency)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted">Twój portfel</dt>
              <dd className={clsx('font-medium', lead >= 0 ? 'text-up' : 'text-down')}>{lead >= 0 ? 'lepszy' : 'gorszy'} o {formatCurrency(Math.abs(lead), baseCurrency)}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-1 text-xs text-muted">
            {marketError ? `Nie udało się pobrać danych: ${market.label}.` : !marketData ? 'Wczytuję porównanie…' : `Brak danych ${market.label} dla całego okresu. Wybierz krótszy zakres.`}
          </p>
        )}
      </> : (
        <p className="mt-2 text-xs text-muted">
          {failed.length ? `Nie udało się pobrać historii cen: ${failed.join(', ')}. Bez niej wykres byłby niepełny. Ponawiam co minutę.`
            : error ? 'Nie udało się pobrać historii cen.' : loading ? 'Wczytuję historię…'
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
