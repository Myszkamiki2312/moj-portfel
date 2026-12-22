'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import type { IChartApi, ISeriesApi } from 'lightweight-charts'
import { useStore } from '@/lib/store/useStore'
import { useWatchlistQuotes } from '@/lib/hooks/useWatchlistQuotes'
import type { AssetPrice, MarketIndex, NewsItem, OHLCBar } from '@/types'
import { useTheme } from '@/lib/hooks/useTheme'
import ChangePill from '@/components/ui/ChangePill'
import { formatPrice, formatVolume } from '@/lib/utils/formatters'
import { cleanBars, formatChartDate, timeKey, nearestBarTime, withLatestQuote } from '@/lib/chart/chartHelpers'
import { buildFxRates, convertMoney, isQuoteCurrency } from '@/lib/utils/currency'
import { newsMatchesAsset } from '@/lib/utils/newsMatch'
import { clsx } from 'clsx'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const TIMEFRAMES = [
  { label: '7D', days: 7 },
  { label: '1M', days: 30 },
  { label: '3M', days: 90 },
  { label: '6M', days: 180 },
  { label: '1R', days: 365 },
]

/** Canvas cannot use CSS variables, so resolve the theme tokens here. */
function themeColor(token: string, alpha = 1): string {
  const rgb = getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim().split(/\s+/).join(', ')
  return `rgba(${rgb}, ${alpha})`
}

function chartTheme() {
  const label = { color: themeColor('muted'), labelBackgroundColor: themeColor('muted') }
  return {
    layout: { background: { color: themeColor('page') }, textColor: themeColor('muted') },
    grid: { vertLines: { visible: false }, horzLines: { color: themeColor('line', 0.6) } },
    crosshair: { vertLine: label, horzLine: label },
  }
}

function seriesTheme(bars: OHLCBar[]) {
  const last = bars[bars.length - 1]
  const trend = themeColor(!last || last.close >= bars[0].close ? 'up' : 'down')
  return {
    lineColor: trend,
    topColor: trend.replace(/, 1\)$/, ', 0.18)'),
    bottomColor: trend.replace(/, 1\)$/, ', 0)'),
    priceLineColor: trend,
    crosshairMarkerBorderColor: themeColor('page'),
    crosshairMarkerBackgroundColor: trend,
    // The default step of 0.01 flattens coins worth a fraction of a cent.
    priceFormat: { type: 'price' as const, precision: 8, minMove: last && last.close < 1 ? 1e-8 : 0.01 },
  }
}

function volumePoints(bars: OHLCBar[]) {
  const color = themeColor('muted', 0.25)
  return bars.flatMap(bar =>
    bar.volume == null || !Number.isFinite(bar.volume) || bar.volume < 0 ? [] : [{ time: bar.time, value: bar.volume, color }]
  )
}

export default function CandlestickChart() {
  const { selectedSymbol, selectedType, watchlist, baseCurrency, addToWatchlist } = useStore()
  const [theme] = useTheme()
  const [days, setDays] = useState(7)
  const sectionRef = useRef<HTMLElement>(null)
  const shownSymbol = useRef(selectedSymbol)
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstance = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const tooltipRef = useRef<HTMLDivElement | null>(null)
  // The chart library loads asynchronously; data that arrives first is drawn once this is set.
  const [chartReady, setChartReady] = useState(false)
  // Bar time ('YYYY-MM-DD') -> the news headline attached to that day's marker.
  const newsByTimeRef = useRef<Map<string, NewsItem>>(new Map())

  const swrKey = `/api/chart?symbol=${selectedSymbol}&type=${selectedType}&days=${days}`
  const { data, isLoading, error } = useSWR<OHLCBar[]>(swrKey, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: false,
  })
  // Same key NewsPanel uses -- SWR dedupes this into one shared request/cache.
  const { data: news = [] } = useSWR<NewsItem[]>('/api/news', fetcher, { revalidateOnFocus: false })

  const newsAsset = useMemo(
    () => watchlist.find(w => w.symbol === selectedSymbol) ?? { symbol: selectedSymbol, name: selectedSymbol },
    [watchlist, selectedSymbol]
  )

  // Only a symbol outside the watchlist (picked in the screener) needs its own request.
  const watchlistQuote = useWatchlistQuotes()(selectedSymbol, selectedType)
  const isWatched = watchlist.some(entry => entry.symbol === selectedSymbol && entry.type === selectedType)
  const { data: ownQuotes } = useSWR<AssetPrice[]>(
    isWatched ? null : `/api/prices?symbols=${selectedSymbol}:${selectedType}`,
    fetcher,
    { refreshInterval: 30000, revalidateOnFocus: false }
  )
  const quote = watchlistQuote ?? ownQuotes?.find(candidate => candidate.symbol === selectedSymbol)
  const { data: indices = [] } = useSWR<MarketIndex[]>('/api/indices', fetcher, { revalidateOnFocus: false })

  const chartBars = useMemo(() => withLatestQuote(cleanBars(data ?? []), quote), [data, quote])

  useEffect(() => {
    if (!chartRef.current) return

    let destroyed = false
    let removeResizeListener: (() => void) | null = null

    async function init() {
      const { createChart, ColorType, CrosshairMode } = await import('lightweight-charts')
      if (destroyed || !chartRef.current) return

      const colors = chartTheme()
      const chart = createChart(chartRef.current, {
        layout: {
          ...colors.layout,
          background: { type: ColorType.Solid, ...colors.layout.background },
          // Canvas text cannot resolve the CSS variable behind the page font.
          fontFamily: getComputedStyle(chartRef.current).fontFamily || 'sans-serif',
          fontSize: 12,
        },
        grid: colors.grid,
        crosshair: { mode: CrosshairMode.Magnet, ...colors.crosshair },
        localization: { locale: 'pl-PL', priceFormatter: (price: number) => formatPrice(price) },
        rightPriceScale: {
          borderVisible: false,
          // Leave the bottom of the pane for the volume histogram overlay.
          scaleMargins: { top: 0.1, bottom: 0.2 },
        },
        timeScale: { borderVisible: false, timeVisible: false },
        // Let the page scroll when the pointer is over the chart.
        handleScroll: { mouseWheel: false, vertTouchDrag: false },
        handleScale: { mouseWheel: false },
        width: chartRef.current.clientWidth,
        height: chartRef.current.clientHeight || 300,
      })

      const areaSeries = chart.addAreaSeries({
        ...seriesTheme([]),
        lineWidth: 2,
        priceLineWidth: 1,
        crosshairMarkerRadius: 5,
      })

      const volumeSeries = chart.addHistogramSeries({
        priceFormat: { type: 'volume' },
        priceScaleId: '', // own overlay scale, independent of the price axis
      })
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.88, bottom: 0 },
      })

      chartInstance.current = chart
      seriesRef.current = areaSeries
      volumeSeriesRef.current = volumeSeries

      // Ensure the tooltip's `position: absolute` is relative to this
      // container, not whatever positioned ancestor happens to be further up.
      chartRef.current.style.position = 'relative'
      const tooltip = document.createElement('div')
      tooltip.style.cssText = `
        position: absolute; display: none; top: 8px; z-index: 20;
        padding: 6px 10px; font-size: 12px; font-family: inherit;
        background: rgb(var(--page)); color: rgb(var(--ink)); border: 1px solid rgb(var(--line));
        border-radius: 8px; box-shadow: 0 2px 8px rgb(0 0 0 / 0.15); pointer-events: none;
        max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      `
      chartRef.current.appendChild(tooltip)
      tooltipRef.current = tooltip

      chart.subscribeCrosshairMove(param => {
        const point = param.point
        if (param.time == null || !point || point.x < 0 || point.y < 0 || !chartRef.current) {
          tooltip.style.display = 'none'
          return
        }
        const seriesValue = param.seriesData.get(areaSeries) as { value?: number } | undefined
        if (seriesValue?.value == null) {
          tooltip.style.display = 'none'
          return
        }

        const newsItem = newsByTimeRef.current.get(timeKey(param.time))
        const date = formatChartDate(param.time)
        const price = formatPrice(seriesValue.value)
        const label = date ? `${date} (${price})` : price
        tooltip.textContent = newsItem
          ? `${label} · ${newsItem.title}`
          : label
        tooltip.style.display = 'block'
        const containerWidth = chartRef.current.clientWidth
        const left = point.x + 12 + tooltip.offsetWidth > containerWidth
          ? point.x - tooltip.offsetWidth - 12
          : point.x + 12
        tooltip.style.left = `${Math.max(0, left)}px`
      })

      const applySize = () => {
        if (!chartRef.current || destroyed) return
        const w = chartRef.current.clientWidth
        const h = chartRef.current.clientHeight
        if (w > 0 && h > 0) {
          chart.applyOptions({ width: w, height: h })
          chart.timeScale().fitContent()
        }
      }

      const ro = new ResizeObserver(applySize)
      ro.observe(chartRef.current)
      // ResizeObserver covers both element and window resize — no need for a
      // separate window 'resize' listener that would fire applySize twice
      removeResizeListener = () => { ro.disconnect() }
      setChartReady(true)
    }

    init()

    return () => {
      destroyed = true
      removeResizeListener?.()
      chartInstance.current?.remove()
      chartInstance.current = null
      seriesRef.current = null
      volumeSeriesRef.current = null
      tooltipRef.current?.remove()
      tooltipRef.current = null
      setChartReady(false)
    }
  }, [])

  useEffect(() => {
    if (!seriesRef.current) return
    if (chartBars.length === 0) {
      seriesRef.current.setData([])
      volumeSeriesRef.current?.setData([])
      seriesRef.current.setMarkers([])
      newsByTimeRef.current.clear()
      if (tooltipRef.current) tooltipRef.current.style.display = 'none'
      return
    }

    seriesRef.current.applyOptions(seriesTheme(chartBars))
    seriesRef.current.setData(chartBars.map(b => ({ time: b.time, value: b.close })))
    volumeSeriesRef.current?.setData(volumePoints(chartBars))

    // News markers: pin each headline about this asset to its nearest trading day's bar.
    const relevantNews = news.filter(item => newsMatchesAsset(item, newsAsset))
    const newsByTime = new Map<string, NewsItem>()
    for (const item of relevantNews) {
      const barTime = nearestBarTime(chartBars, new Date(item.publishedAt).getTime())
      if (barTime && !newsByTime.has(timeKey(barTime))) newsByTime.set(timeKey(barTime), item)
    }
    newsByTimeRef.current = newsByTime
    seriesRef.current.setMarkers(
      [...newsByTime.keys()].map(time => ({
        time,
        position: 'aboveBar' as const,
        color: themeColor('accent'),
        shape: 'circle' as const,
        size: 0.4,
      }))
    )

  // Canvas colours are fixed when drawn, so a theme change has to redraw.
  }, [chartReady, chartBars, news, newsAsset, theme])

  useEffect(() => { chartInstance.current?.applyOptions(chartTheme()) }, [theme])

  // Picking a symbol further down the page should show its chart.
  useEffect(() => {
    if (shownSymbol.current === selectedSymbol) return
    shownSymbol.current = selectedSymbol
    if (sectionRef.current && sectionRef.current.getBoundingClientRect().top < 0) sectionRef.current.scrollIntoView({ block: 'start' })
  }, [selectedSymbol])

  // Refit for a new series only; a quote refresh must not undo the user's zoom.
  useEffect(() => { chartInstance.current?.timeScale().fitContent() }, [chartReady, data])

  const lastBar = chartBars[chartBars.length - 1]
  const firstBar = chartBars[0]
  const overallChange = lastBar && firstBar && firstBar.close > 0
    ? ((lastBar.close - firstBar.close) / firstBar.close) * 100
    : 0
  // The header price is only as fresh as the quote behind it.
  const historyQuality = chartBars[0]?.quality
  const usesQuote = Boolean(quote && lastBar?.close === quote.price)
  const chartQuality = historyQuality !== 'demo' && usesQuote ? quote?.quality : historyQuality
  const currency = quote?.currency
  const basePrice = lastBar && isQuoteCurrency(currency) && currency !== baseCurrency
    ? convertMoney(lastBar.close, currency, baseCurrency, buildFxRates(indices))
    : null
  const historySource = chartBars[0]?.source ?? 'Nieznane źródło'
  const sourceLabel = usesQuote && quote?.source && quote.source !== historySource
    ? `${historySource} + ${quote.source.split(' — ')[0]}`
    : historySource
  const loadFailed = Boolean(error && chartBars.length === 0)
  const qualityLabel = chartQuality === 'demo' ? 'Dane demo' : chartQuality === 'delayed' ? 'Opóźnione' : chartQuality === 'live' ? 'Na żywo'
    : lastBar ? undefined : loadFailed ? 'Błąd' : data === undefined || isLoading ? 'Ładowanie' : 'Brak danych'
  const assetLabel = selectedType === 'crypto' ? 'Krypto' : 'Akcja'

  const name = newsAsset.name !== selectedSymbol ? newsAsset.name : quote?.name.split(' / ')[0] ?? selectedSymbol
  const stats: [string, string][] = lastBar ? [
    ['Otwarcie', formatPrice(lastBar.open)],
    ['Najwyżej', formatPrice(lastBar.high)],
    ['Najniżej', formatPrice(lastBar.low)],
    ...(quote && quote.turnover24h > 0 ? [['Obrót', `${formatVolume(quote.turnover24h)} ${quote.currency}`] as [string, string]] : []),
    ...(quote && quote.marketCap > 0 ? [['Kapitalizacja', `${formatVolume(quote.marketCap)} ${quote.currency}`] as [string, string]] : []),
  ] : []

  return (
    <section ref={sectionRef} aria-label={`Wykres: ${name}`} className="scroll-mt-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-normal">{name}</h1>
          <p className="mt-0.5 text-xs text-muted">{selectedSymbol} · {assetLabel}{qualityLabel ? ` · ${qualityLabel}` : ''}</p>
        </div>
        {isWatched
          ? <span className="rounded-full bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent">✓ Obserwujesz</span>
          : lastBar && <button type="button" className="btn" onClick={() => addToWatchlist({ symbol: selectedSymbol, name, type: selectedType })}>+ Obserwuj</button>}
      </div>

      <div className="mt-3 flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1">
        {lastBar && <>
          <span className="num text-4xl font-normal tracking-tight">
            {formatPrice(lastBar.close)}
            {currency && <span className="ml-1.5 text-base text-muted">{currency}</span>}
          </span>
          <ChangePill percent={overallChange} className="!text-sm" />
          <span className="text-xs text-muted">{TIMEFRAMES.find(t => t.days === days)?.label}</span>
          {basePrice != null && (
            <span className="num text-sm text-muted" title="Przeliczone po bieżącym kursie">≈ {formatPrice(basePrice)} {baseCurrency}</span>
          )}
        </>}
      </div>

      <div className="mt-3 flex gap-1 border-b border-line" role="group" aria-label="Zakres wykresu">
        {TIMEFRAMES.map(tf => (
          <button
            key={tf.label}
            type="button"
            aria-pressed={days === tf.days}
            onClick={() => setDays(tf.days)}
            className={clsx(
              '-mb-px border-b-2 px-3 py-2 text-xs font-medium transition-colors',
              days === tf.days ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'
            )}
          >
            {tf.label}
          </button>
        ))}
      </div>

      <div className="relative mt-2 h-[280px] sm:h-[340px]">
        {isLoading && !loadFailed && chartBars.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-muted">Ładowanie wykresu…</div>
        )}
        {(loadFailed || (!isLoading && data !== undefined && chartBars.length === 0)) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-muted">
            {loadFailed ? 'Błąd pobierania wykresu' : `Brak danych dla ${selectedSymbol}`}
          </div>
        )}
        <div className="absolute inset-0">
          <div ref={chartRef} className="h-full w-full" />
        </div>
      </div>

      {lastBar && (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-x-6">
            {stats.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2 border-b border-line py-2.5 text-xs">
                <dt className="text-muted">{label}</dt>
                <dd className="num font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted" title={`Historia: ${historySource}${usesQuote ? ` · cena: ${quote?.source ?? 'nieznane'} · ${new Date(quote!.lastUpdated).toLocaleString('pl-PL')}` : ''}`}>
            Źródło: {sourceLabel}
          </p>
        </>
      )}
    </section>
  )
}
