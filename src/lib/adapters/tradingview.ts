import { polishName } from '@/lib/utils/companyName'
import type { AssetPrice, MarketIndex, DataQuality } from '@/types'
import { marketInstrument } from '@/lib/markets'

const SCANNER_URL = 'https://scanner.tradingview.com'
const ENABLED = process.env.TRADINGVIEW_UNOFFICIAL_ENABLED !== 'false'
const FRESH_CACHE_MS = 10_000
const STALE_CACHE_MS = 5 * 60_000

const COLUMNS = [
  'name',
  'description',
  'close',
  'change',
  'volume',
  'market_cap_basic',
  'currency',
  'update_mode',
] as const

export interface ScanRow {
  s: string
  d: unknown[]
}

interface ScanResponse {
  data?: ScanRow[]
}

interface ParsedQuote {
  ticker: string
  name: string
  price: number
  changePercent: number
  volume: number
  marketCap: number
  currency: string
  updateMode: string
  lastUpdated: string
  staleUntil: number
}

interface ScanCacheEntry {
  quotes: Map<string, ParsedQuote>
  freshUntil: number
}

const scanCache = new Map<string, ScanCacheEntry>()
const inFlightScans = new Map<string, Promise<Map<string, ParsedQuote>>>()

const STOCK_SUFFIX_EXCHANGES: Record<string, string[]> = {
  WA: ['GPW'],
  DE: ['XETR', 'FWB'],
  L: ['LSE'],
  PA: ['EURONEXT'],
  MI: ['MIL'],
  MC: ['BME'],
  AS: ['EURONEXT'],
  BR: ['EURONEXT'],
  LS: ['EURONEXT'],
  SW: ['SIX'],
  IR: ['EURONEXT'],
  VI: ['VIE'],
  PR: ['PSECZ'],
  BD: ['BET'],
  ST: ['OMXSTO'],
  CO: ['OMXCOP'],
  HE: ['OMXHEX'],
  OL: ['OSL'],
  TO: ['TSX'],
  MX: ['BMV'],
  SA: ['BMFBOVESPA'],
  T: ['TSE'],
  HK: ['HKEX'],
  KS: ['KRX'],
  KQ: ['KRX'],
  TW: ['TWSE'],
  SS: ['SSE'],
  SZ: ['SZSE'],
  NS: ['NSE'],
  BO: ['BSE'],
  SI: ['SGX'],
  AX: ['ASX'],
}

/** Share classes are BRK-B on Yahoo, BRK.B on TradingView, and VOLV_B on Nordic exchanges. Hong Kong drops leading zeros. */
function exchangeName(base: string, exchange: string): string {
  if (exchange === 'HKEX') return base.replace(/^0+/, '')
  return base.replace('-', exchange.startsWith('OMX') ? '_' : '.')
}

const INDEX_TICKERS = [
  { ticker: 'SP:SPX', symbol: 'SPX', name: 'S&P 500' },
  { ticker: 'NASDAQ:NDX', symbol: 'NDX', name: 'NASDAQ 100' },
  { ticker: 'DJ:DJI', symbol: 'DJI', name: 'DJIA' },
  { ticker: 'TVC:VIX', symbol: 'VIX', name: 'VIX' },
  { ticker: 'FX_IDC:USDPLN', symbol: 'USDPLN', name: 'USD/PLN' },
  { ticker: 'FX_IDC:EURPLN', symbol: 'EURPLN', name: 'EUR/PLN' },
  { ticker: 'FX_IDC:GBPPLN', symbol: 'GBPPLN', name: 'GBP/PLN' },
  { ticker: 'FX:EURUSD', symbol: 'EURUSD', name: 'EUR/USD' },
  { ticker: 'TVC:GOLD', symbol: 'GOLD', name: 'GOLD' },
  { ticker: 'NYMEX:CL1!', symbol: 'OIL', name: 'WTI futures' },
]

function numberOrZero(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function parseRow(row: ScanRow, lastUpdated: string, staleUntil: number): ParsedQuote | null {
  if (!Array.isArray(row.d)) return null
  const price = numberOrZero(row.d[2])
  if (price <= 0) return null

  return {
    ticker: row.s,
    name: polishName(typeof row.d[1] === 'string' && row.d[1] ? row.d[1] : String(row.d[0] ?? row.s)),
    price,
    changePercent: numberOrZero(row.d[3]),
    volume: numberOrZero(row.d[4]),
    marketCap: numberOrZero(row.d[5]),
    currency: typeof row.d[6] === 'string' ? row.d[6].trim() : '',
    updateMode: typeof row.d[7] === 'string' ? row.d[7] : 'unknown',
    lastUpdated,
    staleUntil,
  }
}

/** One uncached scanner request. `market` is a country such as 'poland', or 'global'. */
export async function scannerRows(market: string, body: Record<string, unknown>): Promise<ScanRow[]> {
  if (!ENABLED) return []
  const response = await fetch(`${SCANNER_URL}/${market}/scan`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'user-agent': 'Mozilla/5.0 Bloomberg-Dashboard/1.0',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  })

  if (!response.ok) throw new Error(`TradingView scanner ${response.status}`)
  const json = await response.json() as ScanResponse
  if (!Array.isArray(json.data)) throw new Error('TradingView scanner: unexpected response format')
  return json.data
}

async function requestScan(tickers: string[]): Promise<Map<string, ParsedQuote>> {
  const rows = await scannerRows('global', {
    symbols: { tickers, query: { types: [] } },
    columns: COLUMNS,
    // Market cap comes in US dollars unless asked for in the quote's own currency.
    price_conversion: { to_symbol: true },
  })

  const receivedAt = Date.now()
  const lastUpdated = new Date(receivedAt).toISOString()
  const quotes = new Map<string, ParsedQuote>()
  for (const row of rows) {
    const quote = parseRow(row, lastUpdated, receivedAt + STALE_CACHE_MS)
    if (quote) quotes.set(quote.ticker, quote)
  }
  return quotes
}

function unexpiredQuotes(cache: ScanCacheEntry | undefined): Map<string, ParsedQuote> {
  const now = Date.now()
  return new Map([...(cache?.quotes ?? [])].filter(([, quote]) => quote.staleUntil > now))
}

async function scan(tickers: string[]): Promise<Map<string, ParsedQuote>> {
  if (!ENABLED || tickers.length === 0) return new Map()

  const uniqueTickers = [...new Set(tickers)].slice(0, 200).sort()
  const cacheKey = uniqueTickers.join(',')
  const now = Date.now()
  const cached = scanCache.get(cacheKey)
  if (cached && cached.freshUntil > now) return unexpiredQuotes(cached)

  const existingRequest = inFlightScans.get(cacheKey)
  if (existingRequest) return new Map(await existingRequest)

  const request = requestScan(uniqueTickers)
    .then(quotes => {
      const merged = unexpiredQuotes(cached)
      for (const [ticker, quote] of quotes) {
        if (quote.currency || !merged.get(ticker)?.currency) merged.set(ticker, quote)
      }
      scanCache.set(cacheKey, {
        quotes: merged,
        freshUntil: now + FRESH_CACHE_MS,
      })
      return merged
    })
    .catch(error => {
      const stale = unexpiredQuotes(cached)
      if (stale.size) return stale
      throw error
    })
    .finally(() => inFlightScans.delete(cacheKey))
  inFlightScans.set(cacheKey, request)
  return new Map(await request)
}

export function candidatesFor(symbol: string, type: 'stock' | 'crypto'): string[] {
  const normalized = symbol.toUpperCase()
  const instrument = marketInstrument(normalized)
  if (instrument) return [instrument.ticker]
  if (type === 'crypto') {
    return [
      `COINBASE:${normalized}USD`,
      `BINANCE:${normalized}USDT`,
      `KRAKEN:${normalized}USD`,
    ]
  }

  const dot = normalized.lastIndexOf('.')
  if (dot > 0) {
    const base = normalized.slice(0, dot)
    const suffix = normalized.slice(dot + 1)
    const exchanges = STOCK_SUFFIX_EXCHANGES[suffix]
    if (exchanges) return exchanges.map(exchange => `${exchange}:${exchangeName(base, exchange)}`)
  }

  const american = exchangeName(normalized, 'NYSE')
  return [
    `NASDAQ:${american}`,
    `NYSE:${american}`,
    `AMEX:${american}`,
    `GPW:${normalized}`,
  ]
}

function absoluteChange(price: number, percent: number): number {
  if (percent === -100) return 0
  const previous = price / (1 + percent / 100)
  return Number.isFinite(previous) ? price - previous : 0
}

function sourceLabel(quote: ParsedQuote): string {
  const mode = quote.updateMode.replaceAll('_', ' ')
  return `TradingView Scanner — nieoficjalne (${mode})${quote.currency ? ` · ${quote.currency}` : ''}`
}

/** Crypto and currencies stream; exchanges report a mode such as "delayed_streaming_900". Quotes kept through an outage are not live. */
function quality(quote: ParsedQuote): DataQuality {
  return quote.updateMode === 'streaming' && Date.now() - Date.parse(quote.lastUpdated) < 60_000 ? 'live' : 'delayed'
}

function normalizedCurrency(currency: string): string {
  if (currency === 'GBp') return 'GBX'
  const normalized = currency.toUpperCase()
  if (['USDT', 'USDC', 'BUSD'].includes(normalized)) return 'USD'
  return normalized
}

export async function fetchTradingViewPrices(
  symbols: { symbol: string; type: 'stock' | 'crypto' }[]
): Promise<AssetPrice[]> {
  const candidates = new Map(symbols.map(item => [item.symbol, candidatesFor(item.symbol, item.type)]))
  const quotes = await scan([...candidates.values()].flat())

  return symbols.flatMap(item => {
    const instrument = marketInstrument(item.symbol)
    // Indices are quoted in points and come without a currency.
    const quote = candidates.get(item.symbol)?.map(ticker => quotes.get(ticker)).find(candidate => Boolean(candidate?.currency || (candidate && instrument)))
    if (!quote) return []

    return [{
      symbol: item.symbol,
      name: instrument?.name ?? quote.name,
      price: quote.price,
      change24h: absoluteChange(quote.price, quote.changePercent),
      changePercent24h: quote.changePercent,
      turnover24h: quote.volume * quote.price,
      marketCap: quote.marketCap,
      type: item.type,
      currency: normalizedCurrency(quote.currency || instrument?.currency || ''),
      lastUpdated: quote.lastUpdated,
      source: sourceLabel(quote),
      // Exchanges report "streaming" also while they are closed, so only Yahoo can confirm a live share price.
      quality: item.type === 'crypto' || instrument ? quality(quote) : 'delayed',
    }]
  })
}

export async function fetchTradingViewIndices(): Promise<MarketIndex[]> {
  const quotes = await scan(INDEX_TICKERS.map(index => index.ticker))

  return INDEX_TICKERS.flatMap(index => {
    const quote = quotes.get(index.ticker)
    if (!quote) return []

    return [{
      symbol: index.symbol,
      name: index.name,
      value: quote.price,
      change: absoluteChange(quote.price, quote.changePercent),
      pct: quote.changePercent,
      lastUpdated: quote.lastUpdated,
      source: sourceLabel(quote),
      quality: quality(quote),
    }]
  })
}
