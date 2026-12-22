import type { Time, UTCTimestamp } from 'lightweight-charts'
import type { AssetPrice, OHLCBar } from '@/types'

/** Prices can grow many times over in years, so only drop outliers from shorter histories. */
export function cleanBars(data: OHLCBar[], dropOutliers = true): OHLCBar[] {
  if (!data.length) return []
  const sorted = [...data].sort((a, b) => a.time.localeCompare(b.time))
  // Keep the latest version of any duplicate daily bar.
  const deduped = sorted.filter((bar, i, arr) =>
    i === arr.length - 1 || bar.time !== arr[i + 1].time
  ).filter(b => isFinite(b.close) && b.close > 0)

  if (!deduped.length) return []

  if (!dropOutliers) return deduped
  // Median-based outlier filter — removes anomalous bars (>80% deviation from median)
  const closes = [...deduped].map(b => b.close).sort((a, b) => a - b)
  const median = closes[Math.floor(closes.length / 2)]
  return deduped.filter(b => b.close >= median * 0.2 && b.close <= median * 5)
}

/** The chart prints timestamps in UTC, so intraday ones are shifted to show the viewer's local time. */
export function chartTime(time: string): Time {
  if (time.length === 10) return time
  const date = new Date(time)
  return (date.getTime() / 1000 - date.getTimezoneOffset() * 60) as UTCTimestamp
}

export function formatChartDate(time: Time): string {
  const day = timeKey(time)
  const date = new Date(`${day}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return ''

  return date.toLocaleDateString('pl-PL', {
    timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric',
  })
}

// Match chart bars and crosshair events to the same UTC news day.
export function timeKey(time: Time | string): string {
  if (typeof time === 'string') return time.slice(0, 10)
  if (typeof time === 'object' && time !== null && 'year' in time) {
    return `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`
  }
  const date = new Date(Number(time) * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ''
}

export function nearestBarTime(bars: OHLCBar[], targetMs: number): string | null {
  if (!bars.length) return null
  let closest = bars[0]
  let closestDiff = Math.abs(new Date(bars[0].time).getTime() - targetMs)
  for (const bar of bars) {
    const diff = Math.abs(new Date(bar.time).getTime() - targetMs)
    if (diff < closestDiff) {
      closest = bar
      closestDiff = diff
    }
  }
  // Don't attach news to a bar more than 2 days away from its publish date
  return closestDiff <= 2 * 86_400_000 ? closest.time : null
}

/**
 * Ends the history at the current quote, so the chart agrees with the price
 * shown elsewhere even though the two come from different providers.
 * Demo and real data are never joined.
 */
export function withLatestQuote(bars: OHLCBar[], quote: AssetPrice | undefined, today = new Date().toISOString().slice(0, 10)): OHLCBar[] {
  const last = bars[bars.length - 1]
  if (!last || !quote || !Number.isFinite(quote.price) || quote.price <= 0) return bars
  if ((quote.quality === 'demo') !== (last.quality === 'demo')) return bars

  if (last.time >= today) {
    return [...bars.slice(0, -1), {
      ...last,
      close: quote.price,
      high: Math.max(last.high, quote.price),
      low: Math.min(last.low, quote.price),
    }]
  }
  // Crypto trades every day. For stocks a missing bar can mean a closed session.
  if (quote.type !== 'crypto') return bars
  return [...bars, {
    time: last.time.length === 10 ? today : quote.lastUpdated, open: last.close, close: quote.price,
    high: Math.max(last.close, quote.price), low: Math.min(last.close, quote.price),
    source: quote.source, quality: quote.quality, lastUpdated: quote.lastUpdated,
  }]
}
