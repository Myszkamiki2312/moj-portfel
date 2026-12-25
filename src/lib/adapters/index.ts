import type { AssetPrice, DailyClose, OHLCBar } from '@/types'
import { fetchCryptoPrices, fetchCryptoCloses, fetchCryptoOHLC, getCoinId } from './coingecko'
import { fetchStockQuote, fetchStockOHLC } from './finnhub'
import { withYahooPrice, fetchYahooQuote, fetchYahooOHLC, fetchYahooRange, fetchYahooCloses } from './yahoo'
import { marketInstrument, type ChartRange } from '@/lib/markets'
import { getNyseSession } from '@/lib/utils/marketHours'
import { getMockPrices, getMockOHLC } from './mock'
import { fetchTradingViewPrices } from './tradingview'

const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true'

// Cboe Europe trades shares of these exchanges in real time; Yahoo names them "SAPd.XD". Warsaw is left out: hardly anyone trades it there.
const CBOE_SUFFIXES: Record<string, string> = {
  DE: 'd.XD', PA: 'p.XD', AS: 'a.XD', MI: 'm.XD', MC: 'e.XD', BR: 'b.XD', LS: 'u.XD', VI: 'v.XD', IR: 'i.XD', OL: 'o.XD', SW: 'z.XC', L: 'l.XC',
}
// Yahoo itself is in real time for these exchanges.
const LIVE_SUFFIXES = new Set(['ST', 'HE', 'CO'])

/** Yahoo ticker with a real-time price, or null when there is none or the market is closed. */
function liveTicker(symbol: string, now = new Date()): string | null {
  const [base, suffix] = symbol.split('.')
  if (!suffix) {
    const session = getNyseSession(now)
    return session === 'open' || session === 'after-hours' ? symbol : null
  }
  // Starts 20 minutes after the opening: until then the delayed quote still counts its change from the day before.
  const time = now.toLocaleTimeString('en-GB', { timeZone: 'Europe/Warsaw' })
  if ([0, 6].includes(now.getUTCDay()) || time < '09:20' || time > '17:50') return null
  if (LIVE_SUFFIXES.has(suffix)) return symbol
  return CBOE_SUFFIXES[suffix] ? base.replace('-', '') + CBOE_SUFFIXES[suffix] : null
}

/** TradingView delays most stock exchanges by 15 minutes, so take a newer price from Yahoo where it has one. */
async function withLivePrices(prices: AssetPrice[]): Promise<AssetPrice[]> {
  return Promise.all(prices.map(price => {
    const ticker = price.type === 'stock' && price.quality === 'delayed' && !marketInstrument(price.symbol) ? liveTicker(price.symbol) : null
    return ticker ? withYahooPrice(price, ticker) : price
  }))
}

export async function getPrices(symbols: { symbol: string; type: 'stock' | 'crypto' }[]): Promise<AssetPrice[]> {
  const mockPrices = getMockPrices()

  if (DEMO_MODE) return mockPrices.filter(p => symbols.some(s => s.symbol === p.symbol))

  const tradingViewPrices = await fetchTradingViewPrices(symbols).then(withLivePrices).catch(() => [])
  const tradingViewSymbols = new Set(tradingViewPrices.map(price => price.symbol))
  const missing = symbols.filter(item => !tradingViewSymbols.has(item.symbol))

  if (missing.length === 0) return tradingViewPrices

  const cryptoSymbols = missing.filter(s => s.type === 'crypto').map(s => s.symbol)
  const stockSymbols = missing.filter(s => s.type === 'stock').map(s => s.symbol)

  const cryptoPromise = cryptoSymbols.length > 0
    ? fetchCryptoPrices(cryptoSymbols).catch(() => [])
    : Promise.resolve<AssetPrice[]>([])

  const stockPromise = Promise.allSettled(
    stockSymbols.map(async symbol =>
      (await fetchStockQuote(symbol).catch(() => null)) ?? await fetchYahooQuote(symbol)
    )
  )

  const [cryptoPrices, stockResults] = await Promise.all([cryptoPromise, stockPromise])
  const fallbackResults: AssetPrice[] = [...cryptoPrices]

  for (const result of stockResults) {
    if (result.status === 'fulfilled' && result.value) fallbackResults.push(result.value)
  }

  return symbols.flatMap(item => {
    const price = tradingViewPrices.find(candidate => candidate.symbol === item.symbol)
      ?? fallbackResults.find(candidate => candidate.symbol === item.symbol)
      ?? mockPrices.find(candidate => candidate.symbol === item.symbol && candidate.type === item.type)
    return price ? [price] : []
  })
}

// Coins whose `<symbol>-USD` Yahoo ticker is the same asset. Others are not:
// TON-USD and ARB-USD, for example, are unrelated tokens.
const YAHOO_COINS = new Set([
  'BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA', 'AVAX', 'DOT', 'LINK', 'DOGE', 'SHIB',
  'TRX', 'LTC', 'BCH', 'ATOM', 'NEAR', 'OP', 'FIL', 'ICP', 'HBAR',
])

export async function getOHLC(symbol: string, type: 'stock' | 'crypto', days = 90): Promise<OHLCBar[]> {
  if (DEMO_MODE) return getMockOHLC(symbol, days)

  try {
    if (type === 'crypto') {
      if (!getCoinId(symbol)) return getMockOHLC(symbol, days)
      const data = await fetchCryptoOHLC(symbol, Math.min(days, 365), 'day').catch(() => [])
      if (data.length > 0) return data

      // CoinGecko rate-limits keyless clients.
      if (YAHOO_COINS.has(symbol)) {
        const yahooData = await fetchYahooOHLC(`${symbol}-USD`, days)
        if (yahooData.length > 0) return yahooData
      }
    } else {
      const data = await fetchStockOHLC(symbol, days).catch(() => [])
      if (data.length > 0) return data

      const yahooData = await fetchYahooOHLC(symbol, days)
      if (yahooData.length > 0) return yahooData
    }
  } catch {
    // fall through
  }

  return getMockOHLC(symbol, days)
}

// Yahoo has a single bar from 2019 and today's one for some Warsaw indices. A line between them would be made up.
function hasLongGap(bars: OHLCBar[], range: ChartRange): boolean {
  // Bars of the whole history are a month apart; shares can also be suspended for a few months.
  const limit = (range.id === 'MAX' ? 365 : 100) * 86_400_000
  return bars.some((bar, i) => i > 0 && Date.parse(bar.time) - Date.parse(bars[i - 1].time) > limit)
}

/** History for the chart. An empty result means no provider covers this range. */
export async function getHistory(symbol: string, type: 'stock' | 'crypto', range: ChartRange): Promise<OHLCBar[]> {
  const demo = () => range.intraday || range.days > 365 ? [] : getMockOHLC(symbol, range.days)
  if (DEMO_MODE) return demo()

  if (type === 'stock' || YAHOO_COINS.has(symbol)) {
    const bars = await fetchYahooRange(type === 'stock' ? symbol : `${symbol}-USD`, range)
    if (bars.length > 1 && !hasLongGap(bars, range)) return bars
  }
  // Keyless CoinGecko history ends after a year.
  if (type === 'crypto' && getCoinId(symbol) && range.days <= 365) {
    const bars = await fetchCryptoOHLC(symbol, range.intraday && range.days > 1 ? 7 : range.days, range.intraday ? 'intraday' : 'day').catch(() => [])
    const firstDay = range.id === 'YTD' ? `${new Date().getUTCFullYear()}-01-01` : ''
    if (bars.length > 1) return bars.filter(bar => bar.time >= firstDay)
  }
  return demo()
}

export async function getDailyCloses(symbol: string, type: 'stock' | 'crypto', year: number): Promise<DailyClose[]> {
  if (DEMO_MODE) return []
  if (type === 'stock') return fetchYahooCloses(symbol, year)
  if (YAHOO_COINS.has(symbol)) return fetchYahooCloses(`${symbol}-USD`, year)
  return getCoinId(symbol) ? fetchCryptoCloses(symbol) : []
}
