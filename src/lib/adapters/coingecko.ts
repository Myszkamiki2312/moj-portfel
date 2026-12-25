import type { AssetPrice, DailyClose, OHLCBar } from '@/types'
import { fetchFresh } from '@/lib/utils/fetchFresh'

const BASE = 'https://api.coingecko.com/api/v3'

const COIN_IDS: Record<string, string> = {
  BTC:   'bitcoin',
  ETH:   'ethereum',
  SOL:   'solana',
  XRP:   'ripple',
  BNB:   'binancecoin',
  ADA:   'cardano',
  AVAX:  'avalanche-2',
  DOT:   'polkadot',
  MATIC: 'matic-network',
  POL:   'polygon-ecosystem-token',
  LINK:  'chainlink',
  DOGE:  'dogecoin',
  SHIB:  'shiba-inu',
  TON:   'the-open-network',
  TRX:   'tron',
  LTC:   'litecoin',
  BCH:   'bitcoin-cash',
  ATOM:  'cosmos',
  UNI:   'uniswap',
  NEAR:  'near',
  OP:    'optimism',
  ARB:   'arbitrum',
  SUI:   'sui',
  APT:   'aptos',
  PEPE:  'pepe',
  FIL:   'filecoin',
  ICP:   'internet-computer',
  HBAR:  'hedera-hashgraph',
}

function headers(): HeadersInit {
  const key = process.env.COINGECKO_API_KEY
  return key ? { 'x-cg-demo-api-key': key } : {}
}

export function getCoinId(symbol: string): string | undefined {
  return COIN_IDS[symbol.toUpperCase()]
}

export async function fetchCryptoPrices(symbols: string[]): Promise<AssetPrice[]> {
  const ids = symbols
    .map(s => getCoinId(s))
    .filter(Boolean)
    .join(',')

  if (!ids) return []

  const url = `${BASE}/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true`
  const res = await fetchFresh(url, 30, {
    headers: headers(),
    signal: AbortSignal.timeout(8000),
  })

  if (!res.ok) throw new Error(`CoinGecko ${res.status}`)
  const data: unknown = await res.json()
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error('CoinGecko prices: unexpected response format')
  }
  const priceData = data as Record<string, Record<string, number>>

  return symbols
    .filter(s => getCoinId(s))
    .map(symbol => {
      const id = getCoinId(symbol)!
      const d = priceData[id]
      if (!d) return null

      const currentPrice = d.usd
      if (!Number.isFinite(currentPrice) || currentPrice <= 0) return null

      const changePct = d.usd_24h_change ?? 0
      // Absolute change: derived from previous price = current / (1 + pct/100)
      // Using current * pct/100 overstates magnitude; correct formula avoids that
      const prevPrice = changePct === -100 ? currentPrice : currentPrice / (1 + changePct / 100)
      return {
        symbol,
        name: symbol,
        price: currentPrice,
        change24h: currentPrice - prevPrice,
        changePercent24h: changePct,
        turnover24h: d.usd_24h_vol ?? 0,
        marketCap: d.usd_market_cap ?? 0,
        type: 'crypto' as const,
        currency: 'USD',
        lastUpdated: new Date().toISOString(),
        source: 'CoinGecko',
        quality: 'live' as const,
      }
    })
    .filter(Boolean) as AssetPrice[]
}

/** Daily closes of the last year. A point at midnight UTC closes the day before; the last point is the current price. */
export async function fetchCryptoCloses(symbol: string): Promise<DailyClose[]> {
  const id = getCoinId(symbol)
  if (!id) throw new Error(`Unknown coin: ${symbol}`)

  // CoinGecko sends one point a day only for periods above 90 days.
  const res = await fetchFresh(`${BASE}/coins/${id}/market_chart?vs_currency=usd&days=365`, 300, {
    headers: headers(),
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error(`CoinGecko closes ${res.status}`)
  const prices: unknown = (await res.json())?.prices
  if (!Array.isArray(prices)) throw new Error('CoinGecko closes: unexpected response format')

  const closes = new Map<string, number>()
  for (const [time, price] of prices as [number, number][]) {
    if (Number.isFinite(time) && Number.isFinite(price) && price > 0) closes.set(new Date(time - 1).toISOString().slice(0, 10), price)
  }
  return [...closes].map(([time, close]) => ({ time, close }))
}

export async function fetchCryptoOHLC(
  symbol: string,
  days = 30,
  resolution: 'source' | 'day' | 'intraday' = 'source'
): Promise<OHLCBar[]> {
  const id = getCoinId(symbol)
  if (!id) throw new Error(`Unknown coin: ${symbol}`)

  const url = `${BASE}/coins/${id}/ohlc?vs_currency=usd&days=${days}`
  const res = await fetchFresh(url, 300, {
    headers: headers(),
    signal: AbortSignal.timeout(10000),
  })

  if (!res.ok) throw new Error(`CoinGecko OHLC ${res.status}`)
  const data: unknown = await res.json()
  if (!Array.isArray(data)) throw new Error('CoinGecko OHLC: unexpected response format')

  // CoinGecko returns candles spanning several days for requests above 30 days.
  const aggregateDaily = resolution === 'day' && days <= 30
  const candles = (data as [number, number, number, number, number][])
    .filter(([ts]) => typeof ts === 'number' && isFinite(ts))
  if (aggregateDaily) candles.sort(([a], [b]) => a - b)

  const lastUpdated = new Date().toISOString()
  const bars: OHLCBar[] = candles.map(([ts, open, high, low, close]) => ({
    // The timestamp marks the end of the candle. A midnight close ends the previous UTC day.
    time: new Date(aggregateDaily ? ts - 1 : ts).toISOString().slice(0, resolution === 'intraday' ? undefined : 10),
    open,
    high,
    low,
    close,
    source: 'CoinGecko',
    quality: 'live',
    lastUpdated,
  }))
  if (!aggregateDaily) return bars

  const daily: OHLCBar[] = []
  for (const bar of bars) {
    if (![bar.open, bar.high, bar.low, bar.close].every(value => Number.isFinite(value) && value > 0)) continue

    const prev = daily[daily.length - 1]
    if (prev?.time !== bar.time) {
      daily.push(bar)
      continue
    }
    prev.high = Math.max(prev.high, bar.high)
    prev.low = Math.min(prev.low, bar.low)
    prev.close = bar.close
  }
  return daily
}
