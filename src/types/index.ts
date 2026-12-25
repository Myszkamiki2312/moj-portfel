export interface AssetPrice {
  symbol: string
  name: string
  price: number
  change24h: number
  changePercent24h: number
  /** Traded value in `currency` -- never shares or coins, so assets stay comparable. */
  turnover24h: number
  marketCap: number
  type: 'stock' | 'crypto'
  currency: string
  lastUpdated: string
  source?: string
  quality?: DataQuality
}

export type DataQuality = 'live' | 'delayed' | 'demo'
export type PortfolioCurrency = 'PLN' | 'USD' | 'EUR'

export interface OHLCBar {
  /** 'YYYY-MM-DD', or a full ISO time for intraday bars. */
  time: string
  open: number
  high: number
  low: number
  close: number
  volume?: number
  source?: string
  quality?: DataQuality
  lastUpdated?: string
}

export interface NewsItem {
  id: string
  title: string
  summary: string
  url: string
  source: string
  publishedAt: string
  category?: string
  /** Set when the headline is not in Polish. */
  language?: 'en'
}

export interface PriceAlert {
  id: string
  symbol: string
  targetPrice: number
  currency?: string
  direction: 'above' | 'below'
  active: boolean
  triggered: boolean
  createdAt: string
}

export interface ScreenerItem {
  symbol: string
  name: string
  price: number
  change: number
  currency: string
  /** Traded value in `currency`. */
  turnover: number
  rsi: number
  trend: 'bullish' | 'bearish' | 'neutral'
  volatility: number
  type: 'stock' | 'crypto'
  source?: string
  quality?: DataQuality
}

export interface EconomicEvent {
  id: string
  date: string
  time: string
  country: string
  flag: string
  event: string
  importance: 'low' | 'medium' | 'high'
  actual?: string
  forecast?: string
  previous?: string
  source?: string
  sourceUrl?: string
  quality?: DataQuality
}

export interface MarketSummary {
  sentiment: 'bullish' | 'bearish' | 'neutral'
  sentimentScore: number
  summary: string
  keyPoints: string[]
  sectors: { name: string; performance: number; basis?: string }[]
  timestamp: string
  isDemo: boolean
  source?: string
}

export interface Purchase {
  /** 'YYYY-MM-DD'. Missing for positions saved before purchases had dates. */
  date?: string
  quantity: number
  /** Per unit, in the quote currency. */
  price: number
  /** Quote currency to zloty on that day. */
  fxToPln?: number
  /** Rates that show the cost in other portfolio currencies. */
  ratesToPln?: { USD?: number; EUR?: number }
  /** Commission for the whole transaction, in the quote currency. */
  fee?: number
}

/** A sale has the fields of a purchase; its price is what was received per unit. */
export type Sale = Purchase & { date: string }

export interface DailyClose {
  time: string
  close: number
  /** Paid per share to those who bought before this day. */
  dividend?: number
}

export interface AssetDescription {
  text: string
  language: 'pl' | 'en'
  url: string
}

export interface WatchlistEntry {
  symbol: string
  name: string
  type: 'stock' | 'crypto'
  coinId?: string
  purchases?: Purchase[]
  sales?: Sale[]
  /** Totals of the units still held. */
  quantity?: number
  avgPrice?: number
  purchaseFxRateToPln?: number
  /** Names of the user's own lists that include this entry. */
  lists?: string[]
  /** Quote currency of the transactions, for when the asset has no quote any more. */
  currency?: string
}

export interface SymbolMatch {
  symbol: string
  name: string
  type: 'stock' | 'crypto'
  exchange?: string
}

export interface MarketMover extends SymbolMatch {
  price: number
  changePercent: number
  currency: string
}

export interface MarketMovers {
  gainers: MarketMover[]
  losers: MarketMover[]
  active: MarketMover[]
}

export interface EarningsEvent extends SymbolMatch {
  /** ISO time of the expected report. */
  date: string
}

export interface FinancialPeriod {
  label: string
  revenue: number
  netIncome: number
}

export interface AssetDetails {
  exchange?: string
  /** Currency of market cap, earnings and financial statements. */
  currency?: string
  previousClose?: number
  open?: number
  dayLow?: number
  dayHigh?: number
  yearLow?: number
  yearHigh?: number
  volume?: number
  averageVolume?: number
  marketCap?: number
  priceEarnings?: number
  earningsPerShare?: number
  dividendYield?: number
  beta?: number
  sector?: string
  /** ISO country code. */
  country?: string
  employees?: number
  nextEarnings?: string
  annual: FinancialPeriod[]
  quarterly: FinancialPeriod[]
  related: string[]
}

export interface MarketIndex {
  symbol: string
  name: string
  value: number
  change: number
  pct: number
  lastUpdated?: string
  source?: string
  quality?: DataQuality
}
