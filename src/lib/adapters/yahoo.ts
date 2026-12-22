import type { AssetPrice, OHLCBar } from '@/types'
import { fetchFresh } from '@/lib/utils/fetchFresh'

const BASE = 'https://query1.finance.yahoo.com'

// Yahoo Finance suffixes per exchange — tried automatically when base symbol returns no data
const EXCHANGE_SUFFIXES = ['.WA', '.DE', '.L', '.PA', '.MI', '.MC', '.AS', '.BR', '.LS', '.SW']

interface YahooChart {
  meta?: {
    regularMarketPrice?: number
    regularMarketTime?: number
    exchangeTimezoneName?: string
    previousClose?: number
    chartPreviousClose?: number
    regularMarketVolume?: number
    currency?: string
    longName?: string
    shortName?: string
  }
  timestamp?: number[]
  indicators?: { quote?: Partial<Record<'open' | 'high' | 'low' | 'close' | 'volume', (number | null)[]>>[] }
}

export async function fetchYahooChartRaw(ticker: string, params: string): Promise<YahooChart | null> {
  const res = await fetchFresh(`${BASE}/v8/finance/chart/${encodeURIComponent(ticker)}?${params}`, 60, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) return null
  const json = await res.json()
  return json?.chart?.result?.[0] ?? null
}

// Resolve correct Yahoo ticker — tries base symbol first, then all exchange suffixes in parallel
async function resolveYahooTicker(symbol: string, params: string): Promise<{ result: YahooChart; ticker: string } | null> {
  // Try as-is first (works for US stocks and symbols already with suffix e.g. "PKN.WA")
  const base = await fetchYahooChartRaw(symbol, params)
  if (base && (base.meta?.regularMarketPrice ?? 0) > 0) {
    return { result: base, ticker: symbol }
  }

  // Don't try suffixes if symbol already contains a dot (already has an exchange suffix)
  if (symbol.includes('.')) return null

  // Try all exchange suffixes in parallel — first valid response wins
  try {
    return await Promise.any(
      EXCHANGE_SUFFIXES.map(async suffix => {
        const result = await fetchYahooChartRaw(symbol + suffix, params)
        if (result && (result.meta?.regularMarketPrice ?? 0) > 0) {
          return { result, ticker: symbol + suffix }
        }
        throw new Error('no data')
      })
    )
  } catch {
    return null
  }
}

export function previousYahooClose(chart: YahooChart, current: number): number {
  const { meta, timestamp = [] } = chart
  const quoteTime = meta?.regularMarketTime ?? timestamp[timestamp.length - 1]
  if (Number.isFinite(quoteTime) && timestamp.length > 0) {
    const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: meta?.exchangeTimezoneName ?? 'UTC' })
    const sessionDay = dateFormat.format(quoteTime * 1000)
    const closes = chart.indicators?.quote?.[0]?.close ?? []
    for (let i = timestamp.length - 1; i >= 0; i--) {
      const time = timestamp[i]
      if (!Number.isFinite(time) || time >= quoteTime || dateFormat.format(time * 1000) === sessionDay) continue
      return closes[i] ?? meta?.previousClose ?? current
    }
  }

  return meta?.previousClose ?? meta?.chartPreviousClose ?? current
}

export async function fetchYahooQuote(symbol: string): Promise<AssetPrice | null> {
  try {
    const resolved = await resolveYahooTicker(symbol, 'interval=1d&range=2d')
    if (!resolved) return null

    const { result } = resolved
    const meta = result.meta
    const rawCurrency = meta?.currency?.trim()
    const rawPrice = meta?.regularMarketPrice
    if (!rawCurrency || !rawPrice) return null

    // Match TradingView's GBX for sterling quotes expressed in pence.
    const currency = rawCurrency === 'GBp' ? 'GBX' : rawCurrency.toUpperCase()
    const current = rawPrice
    const prev = previousYahooClose(result, current)
    const change = current - prev
    const changePct = prev > 0 ? (change / prev) * 100 : 0

    return {
      symbol,
      name: meta?.longName ?? meta?.shortName ?? symbol,
      price: current,
      change24h: change,
      changePercent24h: changePct,
      turnover24h: (meta?.regularMarketVolume ?? 0) * current,
      marketCap: 0,
      type: 'stock',
      currency,
      lastUpdated: new Date().toISOString(),
      source: 'Yahoo Finance',
      quality: 'delayed',
    }
  } catch {
    return null
  }
}

export async function fetchYahooOHLC(symbol: string, days = 90): Promise<OHLCBar[]> {
  try {
    const range = days <= 30 ? '1mo' : days <= 90 ? '3mo' : days <= 180 ? '6mo' : '1y'
    const resolved = await resolveYahooTicker(symbol, `interval=1d&range=${range}`)
    if (!resolved) return []

    const { result } = resolved
    const timestamps: number[] = result.timestamp ?? []
    const quote = result.indicators?.quote?.[0] ?? {}

    const bars = timestamps
      .map((ts, i) => {
        // Guard against NaN/invalid timestamps from Yahoo Finance
        const ms = typeof ts === 'number' && isFinite(ts) ? ts * 1000 : NaN
        if (!isFinite(ms)) return null
        return {
          time: new Date(ms).toISOString().split('T')[0],
          open:   quote.open?.[i]   ?? 0,
          high:   quote.high?.[i]   ?? 0,
          low:    quote.low?.[i]    ?? 0,
          close:  quote.close?.[i]  ?? 0,
          volume: quote.volume?.[i] ?? 0,
          source: 'Yahoo Finance',
          quality: 'delayed' as const,
          lastUpdated: new Date().toISOString(),
        }
      })
      .filter((b): b is NonNullable<typeof b> => b !== null && b.open > 0 && b.high > 0 && b.low > 0 && b.close > 0)

    // Yahoo's shortest daily range is a month. Count back from the last session,
    // so a suspended listing still has a history.
    const lastBar = bars[bars.length - 1]
    if (!lastBar) return []
    const firstDay = new Date(Date.parse(lastBar.time) - days * 86_400_000).toISOString().slice(0, 10)
    return bars.filter(bar => bar.time >= firstDay)
  } catch {
    return []
  }
}
