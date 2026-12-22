/** Letters, digits and the punctuation used by Yahoo symbols such as ^GSPC, USDPLN=X or BRK-B. */
export function cleanSymbol(value: string): string {
  return value.replace(/[^A-Z0-9.\-^=]/gi, '').toUpperCase().slice(0, 12)
}

export function closesUrl(symbol: string, type: 'stock' | 'crypto', year: number): string {
  return `/api/closes?symbol=${encodeURIComponent(symbol)}&type=${type}&year=${year}`
}

export interface MarketInstrument {
  symbol: string
  /** TradingView has its own names, so the strip and the chart share one price. */
  ticker: string
  name: string
  currency: string
  kind: 'Indeks' | 'Waluta' | 'Surowiec'
}

const index = (symbol: string, ticker: string, name: string, currency: string): MarketInstrument => ({ symbol, ticker, name, currency, kind: 'Indeks' })
const pair = (base: string, quote: string, feed = 'FX_IDC'): MarketInstrument =>
  ({ symbol: `${base}${quote}=X`, ticker: `${feed}:${base}${quote}`, name: `${base}/${quote}`, currency: quote, kind: 'Waluta' })
const commodity = (symbol: string, ticker: string, name: string): MarketInstrument => ({ symbol, ticker, name, currency: 'USD', kind: 'Surowiec' })

const USDPLN = pair('USD', 'PLN')
const EURPLN = pair('EUR', 'PLN')

export const MARKET_GROUPS: { id: string; label: string; items: MarketInstrument[] }[] = [
  { id: 'pl', label: 'Polska', items: [
    index('WIG20.WA', 'GPW:WIG20', 'WIG20', 'PLN'),
    index('WIG.WA', 'GPW:WIG', 'WIG', 'PLN'),
    index('MWIG40.WA', 'GPW:MWIG40', 'mWIG40', 'PLN'),
    index('SWIG80.WA', 'GPW:SWIG80', 'sWIG80', 'PLN'),
    USDPLN,
    EURPLN,
  ] },
  { id: 'us', label: 'USA', items: [
    index('^GSPC', 'SP:SPX', 'S&P 500', 'USD'),
    index('^NDX', 'NASDAQ:NDX', 'NASDAQ 100', 'USD'),
    index('^DJI', 'DJ:DJI', 'Dow Jones', 'USD'),
    index('^RUT', 'TVC:RUT', 'Russell 2000', 'USD'),
    index('^VIX', 'TVC:VIX', 'VIX', 'USD'),
  ] },
  { id: 'eu', label: 'Europa', items: [
    index('^GDAXI', 'XETR:DAX', 'DAX', 'EUR'),
    index('^FTSE', 'TVC:UKX', 'FTSE 100', 'GBP'),
    index('^FCHI', 'TVC:CAC40', 'CAC 40', 'EUR'),
    index('^STOXX50E', 'TVC:SX5E', 'Euro Stoxx 50', 'EUR'),
  ] },
  { id: 'asia', label: 'Azja', items: [
    index('^N225', 'TVC:NI225', 'Nikkei 225', 'JPY'),
    index('^HSI', 'TVC:HSI', 'Hang Seng', 'HKD'),
    index('000001.SS', 'SSE:000001', 'SSE Composite', 'CNY'),
    index('^KS11', 'KRX:KOSPI', 'KOSPI', 'KRW'),
    index('^NSEI', 'NSE:NIFTY', 'Nifty 50', 'INR'),
  ] },
  { id: 'fx', label: 'Waluty', items: [
    USDPLN,
    EURPLN,
    pair('GBP', 'PLN'),
    pair('CHF', 'PLN'),
    pair('EUR', 'USD', 'FX'),
    pair('GBP', 'USD', 'FX'),
  ] },
  { id: 'commodities', label: 'Surowce', items: [
    commodity('GC=F', 'COMEX:GC1!', 'Złoto'),
    commodity('SI=F', 'COMEX:SI1!', 'Srebro'),
    commodity('CL=F', 'NYMEX:CL1!', 'Ropa WTI'),
    commodity('NG=F', 'NYMEX:NG1!', 'Gaz ziemny'),
    commodity('HG=F', 'COMEX:HG1!', 'Miedź'),
  ] },
]

const INSTRUMENTS = new Map(MARKET_GROUPS.flatMap(group => group.items).map(item => [item.symbol, item]))

/** Indices, currency pairs and commodities. They have no company data and cannot be held in the portfolio. */
export function marketInstrument(symbol: string): MarketInstrument | undefined {
  return INSTRUMENTS.get(symbol)
}

export const CHART_RANGES = [
  { id: '1D', yahoo: 'range=1d&interval=5m', days: 1, intraday: true },
  { id: '5D', yahoo: 'range=5d&interval=15m', days: 5, intraday: true },
  { id: '1M', yahoo: 'range=1mo&interval=1d', days: 30, intraday: false },
  { id: '6M', yahoo: 'range=6mo&interval=1d', days: 180, intraday: false },
  { id: 'YTD', yahoo: 'range=ytd&interval=1d', days: 365, intraday: false },
  { id: '1R', yahoo: 'range=1y&interval=1d', days: 365, intraday: false },
  { id: '5L', yahoo: 'range=5y&interval=1wk', days: 1826, intraday: false },
  { id: 'MAX', yahoo: 'range=max&interval=1mo', days: Infinity, intraday: false },
] as const

export type ChartRange = (typeof CHART_RANGES)[number]
export type ChartRangeId = ChartRange['id']

export function chartRange(id: string | null): ChartRange {
  return CHART_RANGES.find(range => range.id === id) ?? CHART_RANGES[2]
}
