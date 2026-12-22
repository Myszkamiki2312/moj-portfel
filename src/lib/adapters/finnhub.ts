import type { AssetPrice, OHLCBar } from '@/types'
import { fetchFresh } from '@/lib/utils/fetchFresh'

const BASE = 'https://finnhub.io/api/v1'

function getKey(): string | undefined {
  return process.env.FINNHUB_KEY
}

export async function fetchStockQuote(symbol: string): Promise<AssetPrice | null> {
  const key = getKey()
  if (!key) return null

  const encodedSymbol = encodeURIComponent(symbol)
  const [quoteRes, profileRes] = await Promise.all([
    fetchFresh(`${BASE}/quote?symbol=${encodedSymbol}&token=${key}`, 60, { signal: AbortSignal.timeout(6000) }),
    fetchFresh(`${BASE}/stock/profile2?symbol=${encodedSymbol}&token=${key}`, 3600, { signal: AbortSignal.timeout(6000) }),
  ])

  if (!quoteRes.ok || !profileRes.ok) return null
  const quote = await quoteRes.json()
  const profile = await profileRes.json()
  const currency = typeof profile?.currency === 'string' ? profile.currency.trim().toUpperCase() : ''

  if (!quote.c || !/^[A-Z]{3}$/.test(currency)) return null
  const quoteTime = new Date(Number.isFinite(quote.t) && quote.t > 0 ? quote.t * 1000 : NaN)

  return {
    symbol,
    name: profile.name ?? symbol,
    price: quote.c,
    change24h: quote.d ?? 0,
    changePercent24h: quote.dp ?? 0,
    turnover24h: (quote.v ?? 0) * quote.c,
    marketCap: profile.marketCapitalization ? profile.marketCapitalization * 1e6 : 0,
    type: 'stock',
    currency,
    lastUpdated: Number.isFinite(quoteTime.getTime()) ? quoteTime.toISOString() : new Date().toISOString(),
    source: 'Finnhub',
    quality: 'live',
  }
}

export async function fetchStockOHLC(symbol: string, days = 90): Promise<OHLCBar[]> {
  const key = getKey()
  if (!key) return []

  const to = Math.floor(Date.now() / 1000)
  const from = to - days * 86400

  const res = await fetchFresh(
    `${BASE}/stock/candle?symbol=${encodeURIComponent(symbol)}&resolution=D&from=${from}&to=${to}&token=${key}`,
    3600,
    { signal: AbortSignal.timeout(8000) }
  )
  if (!res.ok) return []

  const data = await res.json()
  if (data.s !== 'ok' || !data.t) return []

  return (data.t as number[]).reduce<OHLCBar[]>((acc, ts, i) => {
    const open  = data.o?.[i] as number | undefined
    const high  = data.h?.[i] as number | undefined
    const low   = data.l?.[i] as number | undefined
    const close = data.c?.[i] as number | undefined
    if (open != null && high != null && low != null && close != null && isFinite(ts)) {
      acc.push({
        time: new Date(ts * 1000).toISOString().split('T')[0],
        open, high, low, close,
        volume: data.v?.[i] as number | undefined,
        source: 'Finnhub',
        quality: 'live',
        lastUpdated: new Date().toISOString(),
      })
    }
    return acc
  }, [])
}
