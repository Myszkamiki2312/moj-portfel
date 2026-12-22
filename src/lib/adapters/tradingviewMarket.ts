import { polishName } from '@/lib/utils/companyName'
import type { AssetDetails, EarningsEvent, FinancialPeriod, MarketMover, MarketMovers, SymbolMatch } from '@/types'
import { candidatesFor, scannerRows, type ScanRow } from './tradingview'

type CompanyData = Omit<AssetDetails, 'related'>
export type MarketCountry = 'pl' | 'us'

const MARKETS = {
  pl: { scanner: 'poland', exchanges: ['GPW'], minCap: 1e8, minEarningsCap: 5e8 },
  us: { scanner: 'america', exchanges: ['NASDAQ', 'NYSE', 'AMEX'], minCap: 2e9, minEarningsCap: 5e10 },
}

/** TradingView names back to the symbols used by the app: GPW:PKN is PKN.WA, NYSE:BRK.B is BRK-B. */
function appSymbol(ticker: string): string {
  const [exchange, name] = ticker.split(':')
  return exchange === 'GPW' ? `${name}.WA` : name.replace('.', '-')
}

const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined

function marketFilter(country: MarketCountry, minCap: number) {
  return [
    { left: 'type', operation: 'equal', right: 'stock' },
    { left: 'is_primary', operation: 'equal', right: true },
    { left: 'exchange', operation: 'in_range', right: MARKETS[country].exchanges },
    { left: 'market_cap_basic', operation: 'greater', right: minCap },
  ]
}

/** Yahoo ranks Warsaw listings below foreign ones or leaves them out, so ask for them directly. */
export async function searchWarsaw(query: string): Promise<SymbolMatch[]> {
  const rows = await scannerRows('poland', {
    filter: [
      { left: 'name,description', operation: 'match', right: query },
      { left: 'exchange', operation: 'equal', right: 'GPW' },
      { left: 'is_primary', operation: 'equal', right: true },
    ],
    columns: ['description'],
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    range: [0, 3],
  })
  return rows.map(({ s, d }) => ({ symbol: appSymbol(s), name: polishName(text(d[0]) ?? appSymbol(s)), type: 'stock', exchange: 'GPW' }))
}

export async function fetchMovers(country: MarketCountry): Promise<MarketMovers> {
  const load = async (sortBy: string, sortOrder: 'asc' | 'desc'): Promise<MarketMover[]> => {
    const rows = await scannerRows(MARKETS[country].scanner, {
      filter: marketFilter(country, MARKETS[country].minCap),
      columns: ['description', 'close', 'change', 'currency', 'exchange'],
      sort: { sortBy, sortOrder },
      range: [0, 5],
    })
    return rows.flatMap(({ s, d }) => {
      const price = number(d[1])
      const changePercent = number(d[2])
      if (price === undefined || changePercent === undefined) return []
      return [{ symbol: appSymbol(s), name: polishName(text(d[0]) ?? appSymbol(s)), type: 'stock' as const, price, changePercent, currency: text(d[3]) ?? '', exchange: text(d[4]) }]
    })
  }
  const [gainers, losers, active] = await Promise.all([load('change', 'desc'), load('change', 'asc'), load('Value.Traded', 'desc')])
  return {
    gainers: gainers.filter(item => item.changePercent > 0),
    losers: losers.filter(item => item.changePercent < 0),
    active,
  }
}

export async function fetchEarnings(country: MarketCountry): Promise<EarningsEvent[]> {
  const rows = await scannerRows(MARKETS[country].scanner, {
    filter: [
      ...marketFilter(country, MARKETS[country].minEarningsCap),
      { left: 'earnings_release_next_date', operation: 'greater', right: Math.floor(Date.now() / 1000) },
    ],
    columns: ['description', 'earnings_release_next_date', 'exchange'],
    sort: { sortBy: 'earnings_release_next_date', sortOrder: 'asc' },
    range: [0, 20],
  })
  return rows.flatMap(({ s, d }) => {
    const seconds = number(d[1])
    return seconds === undefined ? [] : [{ symbol: appSymbol(s), name: polishName(text(d[0]) ?? appSymbol(s)), type: 'stock' as const, date: new Date(seconds * 1000).toISOString(), exchange: text(d[2]) }]
  })
}

const DETAIL_COLUMNS = [
  'exchange', 'fundamental_currency_code', 'close', 'change_abs', 'open', 'low', 'high', 'price_52_week_low', 'price_52_week_high',
  'volume', 'average_volume_30d_calc', 'market_cap_basic', 'market_cap_calc', 'price_earnings_ttm', 'earnings_per_share_diluted_ttm',
  'dividends_yield_current', 'beta_1_year', 'sector', 'country_code_fund', 'number_of_employees', 'earnings_release_next_date',
  'fiscal_period_fy_h', 'total_revenue_fy_h', 'net_income_fy_h', 'fiscal_period_end_fq', 'total_revenue_fq_h', 'net_income_fq_h',
] as const

/** Histories come newest first; charts read oldest first. */
function periods(labels: string[], revenue: unknown, income: unknown): FinancialPeriod[] {
  if (!Array.isArray(revenue) || !Array.isArray(income)) return []
  return labels.flatMap((label, i) => {
    const sales = number(revenue[i])
    const netIncome = number(income[i])
    return sales === undefined || netIncome === undefined ? [] : [{ label, revenue: sales, netIncome }]
  }).reverse()
}

function quarterLabels(lastQuarterEnd: number | undefined): string[] {
  if (lastQuarterEnd === undefined) return []
  const end = new Date(lastQuarterEnd * 1000)
  return Array.from({ length: 5 }, (_, i) =>
    // Day 1 avoids skipping a month when counting back from the 31st.
    new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 3 * i, 1))
      .toLocaleDateString('pl-PL', { month: 'short', year: 'numeric', timeZone: 'UTC' }))
}

export function parseDetails(row: ScanRow): CompanyData {
  const value = Object.fromEntries(DETAIL_COLUMNS.map((column, i) => [column, row.d[i]])) as Record<(typeof DETAIL_COLUMNS)[number], unknown>
  const close = number(value.close)
  const change = number(value.change_abs)
  const nextEarnings = number(value.earnings_release_next_date)
  const years = Array.isArray(value.fiscal_period_fy_h) ? value.fiscal_period_fy_h.slice(0, 5).map(String) : []
  return {
    exchange: text(value.exchange),
    currency: text(value.fundamental_currency_code),
    previousClose: close !== undefined && change !== undefined ? close - change : undefined,
    open: number(value.open),
    dayLow: number(value.low),
    dayHigh: number(value.high),
    yearLow: number(value.price_52_week_low),
    yearHigh: number(value.price_52_week_high),
    volume: number(value.volume),
    averageVolume: number(value.average_volume_30d_calc),
    marketCap: number(value.market_cap_basic) ?? number(value.market_cap_calc),
    priceEarnings: number(value.price_earnings_ttm),
    earningsPerShare: number(value.earnings_per_share_diluted_ttm),
    dividendYield: number(value.dividends_yield_current),
    beta: number(value.beta_1_year),
    sector: text(value.sector),
    country: text(value.country_code_fund),
    employees: number(value.number_of_employees),
    nextEarnings: nextEarnings && nextEarnings * 1000 > Date.now() ? new Date(nextEarnings * 1000).toISOString() : undefined,
    annual: periods(years, value.total_revenue_fy_h, value.net_income_fy_h),
    quarterly: periods(quarterLabels(number(value.fiscal_period_end_fq)), value.total_revenue_fq_h, value.net_income_fq_h),
  }
}

export async function fetchDetails(symbol: string, type: 'stock' | 'crypto'): Promise<CompanyData | null> {
  const tickers = candidatesFor(symbol, type)
  const rows = await scannerRows('global', {
    symbols: { tickers },
    columns: DETAIL_COLUMNS,
    // The company's main currency: pounds instead of pence, zlotys instead of dollars.
    price_conversion: { to_symbol: false },
  })
  const row = tickers.map(ticker => rows.find(candidate => candidate.s === ticker)).find(Boolean)
  return row ? parseDetails(row) : null
}
