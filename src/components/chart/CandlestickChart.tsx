'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import type { IChartApi, ISeriesApi, SeriesType } from 'lightweight-charts'
import { symbolTaken } from '@/lib/store/symbolTaken'
import { useStore } from '@/lib/store/useStore'
import { useSelectedAsset } from '@/lib/hooks/useSelectedAsset'
import type { AssetPrice, MarketIndex, NewsItem, OHLCBar, SymbolMatch } from '@/types'
import { useTheme } from '@/lib/hooks/useTheme'
import ChangePill from '@/components/ui/ChangePill'
import SymbolSearch from '@/components/ui/SymbolSearch'
import { formatPercent, formatPrice } from '@/lib/utils/formatters'
import { fetcher } from '@/lib/utils/fetcher'
import { CHART_RANGES, chartRange, marketInstrument, type ChartRangeId } from '@/lib/markets'
import { chartTime, cleanBars, formatChartDate, nearestBarTime, timeKey, withLatestQuote } from '@/lib/chart/chartHelpers'
import { chartTheme, themeColor } from '@/lib/chart/theme'
import PurchaseEditor from '@/components/watchlist/PurchaseEditor'
import { buildFxRates, convertMoney, isQuoteCurrency } from '@/lib/utils/currency'
import { confirmRemoval, isUsableQuote } from '@/lib/utils/portfolio'
import { newsMatchesAsset } from '@/lib/utils/newsMatch'
import { clsx } from 'clsx'

const MAX_COMPARED = 3
const PERCENT_SCALE = 2
const NORMAL_SCALE = 0
const LARGE_DASHED_LINE = 3

type Compared = Pick<SymbolMatch, 'symbol' | 'name' | 'type'>

const historyUrl = (symbol: string, type: string, range: ChartRangeId) =>
  `/api/chart?symbol=${encodeURIComponent(symbol)}&type=${type}&range=${range}`

function rangeChange(bars: OHLCBar[]): number | undefined {
  return bars.length > 1 ? (bars[bars.length - 1].close / bars[0].close - 1) * 100 : undefined
}

function seriesTheme(bars: OHLCBar[], startPrice = bars[0]?.close) {
  const last = bars[bars.length - 1]
  const trend = themeColor(!last || last.close >= startPrice ? 'up' : 'down')
  return {
    lineColor: trend,
    topColor: trend.replace(/, 1\)$/, ', 0.18)'),
    bottomColor: trend.replace(/, 1\)$/, ', 0)'),
    priceLineColor: trend,
    crosshairMarkerBorderColor: themeColor('page'),
    crosshairMarkerBackgroundColor: trend,
    // The default step of 0.01 flattens coins worth a fraction of a cent.
    priceFormat: { type: 'price' as const, precision: 8, minMove: !last || last.close >= 10 ? 0.01 : last.close < 1 ? 1e-8 : 0.0001 },
  }
}

function volumePoints(bars: OHLCBar[]) {
  const color = themeColor('muted', 0.25)
  return bars.flatMap(bar =>
    bar.volume == null || !Number.isFinite(bar.volume) || bar.volume < 0 ? [] : [{ time: chartTime(bar.time), value: bar.volume, color }]
  )
}

export default function CandlestickChart() {
  const baseCurrency = useStore(state => state.baseCurrency)
  const { symbol: selectedSymbol, type: selectedType, name, quote } = useSelectedAsset()
  const newsAsset = useMemo(() => ({ symbol: selectedSymbol, name }), [selectedSymbol, name])
  const [theme] = useTheme()
  const [rangeId, setRangeId] = useState<ChartRangeId>('1D')
  const range = chartRange(rangeId)
  const [candles, setCandles] = useState(false)
  // Comparisons belong to one asset and disappear when another is opened.
  const [comparison, setComparison] = useState<{ base: string; items: Compared[] }>({ base: '', items: [] })
  const compared = useMemo(() => comparison.base === selectedSymbol ? comparison.items : [], [comparison, selectedSymbol])
  const setCompared = (items: Compared[]) => setComparison({ base: selectedSymbol, items })
  const [picking, setPicking] = useState(false)
  const [buying, setBuying] = useState<string | null>(null)
  const assetKey = `${selectedType}:${selectedSymbol}`
  const watched = useStore(state => state.watchlist.find(entry => entry.symbol === selectedSymbol && entry.type === selectedType))
  const taken = useStore(state => symbolTaken(state.watchlist, selectedSymbol, selectedType))
  const [refused, setRefused] = useState<string | null>(null)
  const sectionRef = useRef<HTMLElement>(null)
  const shownSymbol = useRef(selectedSymbol)
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstance = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null)
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null)
  const extraSeriesRef = useRef<ISeriesApi<SeriesType>[]>([])
  // What the tooltip shows for each point in time.
  const labelsRef = useRef<Map<string, string>>(new Map())
  const tooltipRef = useRef<HTMLDivElement | null>(null)
  // The chart library loads asynchronously; data that arrives first is drawn once this is set.
  const [chartReady, setChartReady] = useState(false)


  const { data, isLoading, error } = useSWR<OHLCBar[]>(historyUrl(selectedSymbol, selectedType, rangeId), fetcher, {
    refreshInterval: range.intraday ? 60_000 : 0,
    revalidateOnFocus: false,
    keepPreviousData: false,
  })
  const { data: comparedHistory = [] } = useSWR<OHLCBar[][]>(
    compared.length ? compared.map(item => historyUrl(item.symbol, item.type, rangeId)) : null,
    (urls: string[]) => Promise.all(urls.map(url => fetcher(url))),
    { refreshInterval: range.intraday ? 60_000 : 0, revalidateOnFocus: false }
  )
  // Same key NewsPanel uses -- SWR dedupes this into one shared request/cache.
  const { data: news = [] } = useSWR<NewsItem[]>('/api/news', fetcher, { revalidateOnFocus: false })

  const { data: indices = [] } = useSWR<MarketIndex[]>('/api/indices', fetcher, { revalidateOnFocus: false })

  const chartBars = useMemo(() => withLatestQuote(cleanBars(data ?? [], range.days <= 365), quote), [data, quote, range])
  const comparedBars = useMemo(() => comparedHistory.map(bars => cleanBars(bars, range.days <= 365)), [comparedHistory, range])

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
        localization: { locale: 'pl-PL', priceFormatter: (price: number) => formatPrice(price), percentageFormatter: (percent: number) => formatPercent(percent) },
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
        lastValueVisible: false,
        priceLineVisible: false,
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
        const label = labelsRef.current.get(typeof param.time === 'number' ? String(param.time) : timeKey(param.time))
        if (!label) {
          tooltip.style.display = 'none'
          return
        }
        tooltip.textContent = label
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
      extraSeriesRef.current = []
      tooltipRef.current?.remove()
      tooltipRef.current = null
      setChartReady(false)
    }
  }, [])

  // Today's chart shows where the day started: at the previous close.
  const previousClose = rangeId === '1D' && !compared.length && quote && quote.quality !== 'demo' && chartBars.length && chartBars[0].quality !== 'demo'
    ? quote.price / (1 + quote.changePercent24h / 100)
    : undefined

  useEffect(() => {
    const chart = chartInstance.current
    const area = seriesRef.current
    if (!chart || !area) return

    for (const series of extraSeriesRef.current) chart.removeSeries(series)
    extraSeriesRef.current = []
    labelsRef.current.clear()
    if (chartBars.length === 0) {
      area.setData([])
      volumeSeriesRef.current?.setData([])
      area.setMarkers([])
      if (tooltipRef.current) tooltipRef.current.style.display = 'none'
      return
    }

    const comparing = compared.length > 0
    const showCandles = candles && !comparing
    chart.applyOptions({
      rightPriceScale: { mode: comparing ? PERCENT_SCALE : NORMAL_SCALE },
      timeScale: { timeVisible: range.intraday, secondsVisible: false },
    })
    const main = themeColor('series-1')
    area.applyOptions({
      ...seriesTheme(chartBars, previousClose),
      ...(comparing ? { lineColor: main, priceLineColor: main, topColor: 'transparent', bottomColor: 'transparent' } : {}),
      visible: !showCandles,
    })
    area.setData(chartBars.map(b => ({ time: chartTime(b.time), value: b.close })))
    volumeSeriesRef.current?.setData(comparing ? [] : volumePoints(chartBars))

    if (showCandles) {
      const up = themeColor('up')
      const down = themeColor('down')
      const series = chart.addCandlestickSeries({
        upColor: up, wickUpColor: up, borderUpColor: up, downColor: down, wickDownColor: down, borderDownColor: down,
        priceFormat: seriesTheme(chartBars).priceFormat,
      })
      series.setData(chartBars.map(({ time, open, high, low, close }) => ({ time: chartTime(time), open, high, low, close })))
      extraSeriesRef.current.push(series)
    }

    const labels = labelsRef.current
    for (const bar of chartBars) {
      const date = `${formatChartDate(bar.time)}${range.intraday ? ` ${new Date(bar.time).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}` : ''}`
      const value = comparing ? `${selectedSymbol} ${formatPercent((bar.close / chartBars[0].close - 1) * 100)}`
        : showCandles ? `O ${formatPrice(bar.open)} · Maks. ${formatPrice(bar.high)} · Min. ${formatPrice(bar.low)} · Z ${formatPrice(bar.close)}`
          : formatPrice(bar.close)
      labels.set(String(chartTime(bar.time)), `${date} · ${value}`)
    }

    if (comparing) {
      compared.forEach((item, i) => {
        const bars = comparedBars[i]
        if (!bars?.length) return
        const series = chart.addLineSeries({ color: themeColor(`series-${i + 2}`), lineWidth: 2, priceLineVisible: false })
        series.setData(bars.map(b => ({ time: chartTime(b.time), value: b.close })))
        extraSeriesRef.current.push(series)
        for (const bar of bars) {
          const key = String(chartTime(bar.time))
          const label = labels.get(key)
          if (label) labels.set(key, `${label} · ${item.symbol} ${formatPercent((bar.close / bars[0].close - 1) * 100)}`)
        }
      })
      area.setMarkers([])
      return
    }

    // News markers: pin each headline about this asset to the nearest bar.
    const newsByTime = new Map<string, NewsItem>()
    for (const item of news) {
      const published = new Date(item.publishedAt).getTime()
      if (published < Date.parse(chartBars[0].time) || !newsMatchesAsset(item, newsAsset)) continue
      const barTime = nearestBarTime(chartBars, published)
      if (barTime && !newsByTime.has(barTime)) newsByTime.set(barTime, item)
    }
    for (const [time, item] of newsByTime) {
      const key = String(chartTime(time))
      labels.set(key, `${labels.get(key)} · ${item.title}`)
    }
    area.setMarkers(
      [...newsByTime.keys()].sort().map(time => ({
        time: chartTime(time),
        position: 'aboveBar' as const,
        color: themeColor('accent'),
        shape: 'circle' as const,
        size: 0.4,
      }))
    )
  // Canvas colours are fixed when drawn, so a theme change has to redraw.
  }, [chartReady, chartBars, news, newsAsset, theme, range, candles, compared, comparedBars, selectedSymbol, previousClose])

  useEffect(() => {
    const area = seriesRef.current
    if (!area || previousClose === undefined) return
    const line = area.createPriceLine({
      price: previousClose, color: themeColor('muted'), lineWidth: 1, lineStyle: LARGE_DASHED_LINE, axisLabelVisible: true, title: 'Poprz. zamkn.',
    })
    // The whole chart may be gone already when the page closes.
    return () => { if (seriesRef.current === area) area.removePriceLine(line) }
  }, [chartReady, previousClose, theme])

  useEffect(() => {
    document.title = `${name}${quote ? ` ${formatPrice(quote.price)}` : ''} · Mój Portfel`
  }, [name, quote])

  useEffect(() => { chartInstance.current?.applyOptions(chartTheme()) }, [theme])

  // Picking a symbol further down the page should show its chart.
  useEffect(() => {
    if (shownSymbol.current === selectedSymbol) return
    shownSymbol.current = selectedSymbol
    if (sectionRef.current && sectionRef.current.getBoundingClientRect().top < 0) sectionRef.current.scrollIntoView({ block: 'start' })
  }, [selectedSymbol])

  // Refit for a new series only; a quote refresh must not undo the user's zoom.
  useEffect(() => { chartInstance.current?.timeScale().fitContent() }, [chartReady, data, comparedHistory])

  const lastBar = chartBars[chartBars.length - 1]
  const firstBar = chartBars[0]
  const historyQuality = firstBar?.quality
  // The current price is the same on every range, also where there is no history. Demo and real data are never mixed.
  const usesQuote = isUsableQuote(quote) && historyQuality !== 'demo'
  const price = usesQuote ? quote?.price : lastBar?.close
  // Today's change counts from the previous close, not from the first trade of the day.
  const showsToday = usesQuote && (rangeId === '1D' || !lastBar)
  const overallChange = showsToday ? quote?.changePercent24h : rangeChange(chartBars)
  // The header price is only as fresh as the quote behind it.
  const chartQuality = usesQuote ? quote?.quality : historyQuality
  const instrument = marketInstrument(selectedSymbol)
  const isIndex = instrument?.kind === 'Indeks'
  const currency = isIndex ? undefined : quote?.currency
  const fxRates = buildFxRates(indices)
  const basePrice = price !== undefined && isQuoteCurrency(currency) && currency !== baseCurrency
    ? convertMoney(price, currency, baseCurrency, fxRates)
    : null
  const historySource = chartBars[0]?.source ?? 'Nieznane źródło'
  const sourceLabel = usesQuote && quote?.source && quote.source !== historySource
    ? `${historySource} + ${quote.source.split(' — ')[0]}`
    : historySource
  const loadFailed = Boolean(error && chartBars.length === 0)
  const qualityLabel = chartQuality === 'demo' ? 'Dane demo' : chartQuality === 'delayed' ? 'Opóźnione' : chartQuality === 'live' ? 'Na żywo'
    : price !== undefined ? undefined : loadFailed ? 'Błąd' : data === undefined || isLoading ? 'Ładowanie' : 'Brak danych'
  const assetLabel = instrument?.kind ?? (selectedType === 'crypto' ? 'Krypto' : 'Akcja')

  return (
    <section ref={sectionRef} aria-label={`Wykres: ${name}`} className="scroll-mt-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-normal">{name}</h1>
          <p className="mt-0.5 text-xs text-muted">{selectedSymbol} · {assetLabel}{qualityLabel ? ` · ${qualityLabel}` : ''}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!instrument && <button type="button" aria-expanded={buying === assetKey && !taken} onClick={() => taken ? setRefused(assetKey) : setBuying(buying === assetKey ? null : assetKey)} className="btn">+ Dodaj zakup</button>}
          <WatchButton symbol={selectedSymbol} name={name} type={selectedType} onRefused={() => setRefused(assetKey)} />
        </div>
      </div>
      {taken && refused === assetKey && <p role="alert" className="mt-2 text-xs text-down">{taken}</p>}
      {buying === assetKey && !instrument && !taken && (
        <div className="mt-3 max-w-md overflow-hidden rounded-2xl border border-line">
          <PurchaseEditor
            key={assetKey}
            entry={watched ?? { symbol: selectedSymbol, name, type: selectedType }}
            quote={quote}
            fxRates={fxRates}
            onClose={() => setBuying(null)}
          />
        </div>
      )}

      <div className="mt-3 flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1">
        {price !== undefined && <>
          <span className="num text-4xl font-normal tracking-tight">
            {formatPrice(price)}
            {(currency || isIndex) && <span className="ml-1.5 text-base text-muted">{currency ?? 'pkt'}</span>}
          </span>
          <ChangePill percent={overallChange} className="!text-sm" />
          <span className="text-xs text-muted">{showsToday ? 'dzisiaj' : range.id}</span>
          {basePrice != null && (
            <span className="num text-sm text-muted" title="Przeliczone po bieżącym kursie">≈ {formatPrice(basePrice)} {baseCurrency}</span>
          )}
        </>}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 border-b border-line">
        <div className="no-scrollbar flex overflow-x-auto" role="group" aria-label="Zakres wykresu">
          {CHART_RANGES.map(({ id }) => (
            <button
              key={id}
              type="button"
              aria-pressed={rangeId === id}
              onClick={() => setRangeId(id)}
              className={clsx(
                'border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                rangeId === id ? 'border-accent text-accent' : 'border-transparent text-muted hover:text-ink'
              )}
            >
              {id}
            </button>
          ))}
        </div>
        <div className="flex gap-1 py-1">
          <button type="button" aria-pressed={candles} disabled={compared.length > 0} onClick={() => setCandles(!candles)} className={clsx('chip disabled:opacity-40', candles && 'chip-on')}>Świece</button>
          <button type="button" aria-expanded={picking} disabled={compared.length >= MAX_COMPARED} onClick={() => setPicking(!picking)} className={clsx('chip disabled:opacity-40', picking && 'chip-on')}>+ Porównaj</button>
        </div>
      </div>

      {picking && (
        <div className="mt-3 max-w-md">
          <SymbolSearch
            autoFocus
            label="Dodaj do porównania"
            onSelect={item => {
              setPicking(false)
              if (item.symbol !== selectedSymbol && !compared.some(other => other.symbol === item.symbol)) setCompared([...compared, item])
            }}
          />
        </div>
      )}
      {compared.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Porównywane aktywa">
          {[{ symbol: selectedSymbol, name, type: selectedType }, ...compared].map((item, i) => {
            const bars = i === 0 ? chartBars : comparedBars[i - 1]
            const change = bars && rangeChange(bars)
            return (
              <li key={item.symbol} className="flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs">
                <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: `rgb(var(--series-${i + 1}))` }} />
                <span className="max-w-[160px] truncate">{item.name}</span>
                <span className="num font-medium">{change !== undefined ? formatPercent(change) : bars ? 'Brak danych' : '…'}</span>
                {i > 0 && <button type="button" aria-label={`Usuń ${item.symbol} z porównania`} onClick={() => setCompared(compared.filter(other => other !== item))} className="text-muted hover:text-down">✕</button>}
              </li>
            )
          })}
        </ul>
      )}
      {compared.length > 0 && rangeId === '1D' && <p className="mt-2 text-xs text-muted">W porównaniu zmiana liczona od początku sesji, nie od poprzedniego zamknięcia.</p>}

      <div className="relative mt-2 h-[280px] sm:h-[340px]">
        {isLoading && !loadFailed && chartBars.length === 0 && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-muted">Ładowanie wykresu…</div>
        )}
        {(loadFailed || (!isLoading && data !== undefined && chartBars.length === 0)) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-muted">
            {loadFailed ? 'Błąd pobierania wykresu' : price !== undefined ? 'Brak historii dla tego zakresu' : `Brak danych dla ${selectedSymbol}`}
          </div>
        )}
        <div className="absolute inset-0">
          <div ref={chartRef} className="h-full w-full" />
        </div>
      </div>

      {lastBar && (
          <p className="mt-2 text-xs text-muted" title={`Historia: ${historySource}${usesQuote ? ` · cena: ${quote?.source ?? 'nieznane'} · ${new Date(quote!.lastUpdated).toLocaleString('pl-PL')}` : ''}`}>
            Źródło: {sourceLabel}
          </p>
      )}
    </section>
  )
}

function WatchButton({ symbol, name, type, onRefused }: Compared & { onRefused: () => void }) {
  const { watchlist, lists, addToWatchlist, removeFromWatchlist, toggleInList } = useStore()
  const entry = watchlist.find(item => item.symbol === symbol && item.type === type)
  if (!entry) return <button type="button" className="btn" onClick={() => { if (!addToWatchlist({ symbol, name, type })) onRefused() }}>+ Obserwuj</button>

  return (
    <details key={symbol} className="relative">
      <summary className="cursor-pointer list-none rounded-full bg-accent-soft px-3 py-1.5 text-xs font-medium text-accent [&::-webkit-details-marker]:hidden">✓ Obserwujesz</summary>
      <div className="absolute right-0 top-full z-30 mt-2 flex w-56 flex-col gap-2 rounded-2xl border border-line bg-page p-3 text-xs shadow-lg">
        {lists.map(list => (
          <label key={list} className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" checked={entry.lists?.includes(list) ?? false} onChange={() => toggleInList(symbol, list)} />
            <span className="truncate">{list}</span>
          </label>
        ))}
        {!lists.length && <p className="text-muted">Własne listy utworzysz w panelu Obserwowane.</p>}
        <button type="button" className="btn" onClick={() => { if (confirmRemoval(entry)) removeFromWatchlist(symbol) }}>Przestań obserwować</button>
      </div>
    </details>
  )
}
