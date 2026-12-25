import type { AssetPrice, DailyClose, OHLCBar } from '@/types'
import { fetchFresh } from '@/lib/utils/fetchFresh'
import type { ChartRange } from '@/lib/markets'

const BASE = 'https://query1.finance.yahoo.com'

// Yahoo Finance suffixes per exchange — tried automatically when base symbol returns no data.
// Warsaw comes first, because quotes look for a symbol without a suffix there too (see candidatesFor in tradingview.ts).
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
  events?: { dividends?: Record<string, { amount?: number; date?: number }> }
  indicators?: { quote?: Partial<Record<'open' | 'high' | 'low' | 'close' | 'volume', (number | null)[]>>[] }
}

export async function fetchYahooChartRaw(ticker: string, params: string, revalidate = 60): Promise<YahooChart | null> {
  const res = await fetchFresh(`${BASE}/v8/finance/chart/${encodeURIComponent(ticker)}?${params}`, revalidate, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(6000),
  })
  // These answers mean that Yahoo has no such data. Any other one is a failure that says nothing about the ticker.
  if ([400, 404, 422].includes(res.status)) return null
  if (!res.ok) throw new Error(`Yahoo ${res.status}`)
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

  // Try all exchange suffixes in parallel — first valid response in the order of the list wins.
  // The fastest one, or the next one after a failure, could be another company on every request.
  const attempts = EXCHANGE_SUFFIXES.map(suffix => fetchYahooChartRaw(symbol + suffix, params))
  for (const attempt of attempts) attempt.catch(() => undefined)
  for (const [i, attempt] of attempts.entries()) {
    const result = await attempt
    if (result && (result.meta?.regularMarketPrice ?? 0) > 0) return { result, ticker: symbol + EXCHANGE_SUFFIXES[i] }
  }
  return null
}

/** Match TradingView's GBX for sterling quotes expressed in pence. */
function normalizedCurrency(currency: string | undefined): string | undefined {
  const raw = currency?.trim()
  return raw === 'GBp' ? 'GBX' : raw?.toUpperCase()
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

// A price this recent counts as live.
const LIVE_SECONDS = 120
// Longer than the after-hours session, shorter than the night: rejects the previous session's price.
const SESSION_SECONDS = 5 * 3600

// An older price from another exchange is no better than the delayed one.
const OTHER_EXCHANGE_SECONDS = 15 * 60

/**
 * Replaces a delayed price with a newer one from Yahoo, or keeps the quote.
 * `ticker` may name the same share on another exchange; the daily change still counts from the home exchange's close.
 */
export async function withYahooPrice(quote: AssetPrice, ticker = quote.symbol): Promise<AssetPrice> {
  const chart = await fetchYahooChartRaw(ticker, 'interval=1d&range=2d', 0).catch(() => null)
  const { regularMarketPrice: price, regularMarketTime: time, currency } = chart?.meta ?? {}
  if (!chart || !price || !time || normalizedCurrency(currency) !== quote.currency) return quote
  const elsewhere = ticker !== quote.symbol
  const age = Date.now() / 1000 - time
  if (age > (elsewhere ? OTHER_EXCHANGE_SECONDS : SESSION_SECONDS)) return quote
  // A big gap means that the ticker belongs to another company.
  if (elsewhere && Math.abs(price / quote.price - 1) > 0.1) return quote
  const previous = elsewhere ? quote.price - quote.change24h : previousYahooClose(chart, price)
  return {
    ...quote,
    price,
    change24h: price - previous,
    changePercent24h: previous > 0 ? (price / previous - 1) * 100 : 0,
    lastUpdated: new Date(time * 1000).toISOString(),
    source: elsewhere ? 'Cboe Europe (Yahoo Finance)' : 'Yahoo Finance',
    quality: age <= LIVE_SECONDS ? 'live' : 'delayed',
  }
}

export async function fetchYahooQuote(symbol: string): Promise<AssetPrice | null> {
  try {
    const resolved = await resolveYahooTicker(symbol, 'interval=1d&range=2d')
    if (!resolved) return null

    const { result } = resolved
    const meta = result.meta
    const currency = normalizedCurrency(meta?.currency)
    const rawPrice = meta?.regularMarketPrice
    if (!currency || !rawPrice) return null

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

function toBars({ meta, timestamp = [], indicators }: YahooChart, intraday: boolean): OHLCBar[] {
  const quote = indicators?.quote?.[0] ?? {}
  // Weekly and monthly bars start at local midnight, which is the previous day in UTC.
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: meta?.exchangeTimezoneName ?? 'UTC' })
  const lastUpdated = new Date().toISOString()

  return timestamp.flatMap((seconds, i) => {
    if (!Number.isFinite(seconds)) return []
    const [open, high, low, close] = [quote.open?.[i], quote.high?.[i], quote.low?.[i], quote.close?.[i]]
    if (!open || !high || !low || !close || Math.min(open, high, low, close) <= 0) return []
    const date = new Date(seconds * 1000)
    return [{
      time: intraday ? date.toISOString() : dayFormat.format(date),
      open, high, low, close,
      volume: quote.volume?.[i] ?? 0,
      source: 'Yahoo Finance',
      quality: 'delayed' as const,
      lastUpdated,
    }]
  })
}

function mergeDays(bars: OHLCBar[]): OHLCBar[] {
  const days: OHLCBar[] = []
  for (const bar of bars) {
    const day = days[days.length - 1]
    if (day?.time !== bar.time) {
      days.push({ ...bar })
      continue
    }
    day.high = Math.max(day.high, bar.high)
    day.low = Math.min(day.low, bar.low)
    day.close = bar.close
    day.volume = (day.volume ?? 0) + (bar.volume ?? 0)
  }
  return days
}

export async function fetchYahooOHLC(symbol: string, days = 90): Promise<OHLCBar[]> {
  try {
    const range = days <= 30 ? '1mo' : days <= 90 ? '3mo' : days <= 180 ? '6mo' : '1y'
    const resolved = await resolveYahooTicker(symbol, `interval=1d&range=${range}`)
    if (!resolved) return []

    // Yahoo's shortest daily range is a month. Count back from the last session,
    // so a suspended listing still has a history.
    const bars = toBars(resolved.result, false)
    const lastBar = bars[bars.length - 1]
    if (!lastBar) return []
    const firstDay = new Date(Date.parse(lastBar.time) - days * 86_400_000).toISOString().slice(0, 10)
    return bars.filter(bar => bar.time >= firstDay)
  } catch {
    return []
  }
}

export async function fetchYahooRange(symbol: string, range: ChartRange): Promise<OHLCBar[]> {
  try {
    const resolved = await resolveYahooTicker(symbol, range.yahoo)
    if (!resolved) return []
    const bars = toBars(resolved.result, range.intraday)
    if (bars.length > 1 || range.intraday || !range.yahoo.endsWith('interval=1d')) return bars

    // Some Warsaw indices have hourly history only.
    const hourly = await fetchYahooChartRaw(resolved.ticker, range.yahoo.replace('interval=1d', 'interval=1h'))
    return hourly ? mergeDays(toBars(hourly, false)) : bars
  } catch {
    return []
  }
}

/** Daily closes since late December before the given year, so its first days have a previous session. */
export async function fetchYahooCloses(symbol: string, year: number): Promise<DailyClose[]> {
  const from = Date.UTC(year - 1, 11, 15) / 1000
  const to = Math.ceil(Date.now() / 86_400_000) * 86_400
  const resolved = await resolveYahooTicker(symbol, `period1=${from}&period2=${to}&interval=1d&events=div`)
  if (!resolved) return []
  const closes: DailyClose[] = mergeDays(toBars(resolved.result, false)).map(({ time, close }) => ({ time, close }))
  const { events, meta } = resolved.result
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: meta?.exchangeTimezoneName ?? 'UTC' })
  for (const { amount, date } of Object.values(events?.dividends ?? {})) {
    if (!amount || !date || amount < 0) continue
    const time = dayFormat.format(new Date(date * 1000))
    const day = closes.find(item => item.time >= time)
    if (day) day.dividend = (day.dividend ?? 0) + amount
  }
  return closes
}
