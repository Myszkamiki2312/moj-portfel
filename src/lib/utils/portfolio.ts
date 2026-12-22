import type { AssetPrice, DailyClose, PortfolioCurrency, Purchase, WatchlistEntry } from '@/types'
import { convertMoney, isQuoteCurrency, type FxRatesToPln, type QuoteCurrency } from './currency'

export interface PositionMetrics {
  value: number
  cost: number
  pnl: number
  pnlPct: number
  estimatedPurchaseFx: boolean
}

export interface PortfolioPoint {
  time: string
  value: number
  cost: number
}

/** Currencies whose daily rates value a portfolio; the zloty is the reference. */
export type FxHistory = Partial<Record<'USD' | 'EUR' | 'GBP', DailyClose[]>>

export function isPositiveFinite(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0
}

export function isUsableQuote(quote: AssetPrice | undefined): quote is AssetPrice {
  return !!quote && quote.quality !== 'demo' && isPositiveFinite(quote.price)
}

/** Every purchase of an entry. Positions saved before purchases had dates count as one undated purchase. */
export function entryPurchases(entry: WatchlistEntry): Purchase[] {
  if (entry.purchases?.length) return entry.purchases
  if (!isPositiveFinite(entry.quantity) || !isPositiveFinite(entry.avgPrice)) return []
  return [{
    quantity: entry.quantity,
    price: entry.avgPrice,
    ...(isPositiveFinite(entry.purchaseFxRateToPln) ? { fxToPln: entry.purchaseFxRateToPln } : {}),
  }]
}

/** Entry fields for a list of purchases, with the totals that follow from it. */
export function purchaseFields(purchases: Purchase[]): Pick<WatchlistEntry, 'purchases' | 'quantity' | 'avgPrice' | 'purchaseFxRateToPln'> {
  if (!purchases.length) return { purchases: undefined, quantity: undefined, avgPrice: undefined, purchaseFxRateToPln: undefined }
  const quantity = purchases.reduce((sum, item) => sum + item.quantity, 0)
  const cost = purchases.reduce((sum, item) => sum + item.quantity * item.price, 0)
  return {
    purchases: [...purchases].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')),
    quantity,
    avgPrice: cost / quantity,
    purchaseFxRateToPln: purchases.every(item => item.fxToPln)
      ? purchases.reduce((sum, item) => sum + item.quantity * item.price * item.fxToPln!, 0) / cost
      : undefined,
  }
}

/** Cost in the portfolio currency at the rates of the purchase day; today's rates fill in for missing ones. */
export function purchaseCost(purchase: Purchase, currency: QuoteCurrency, base: PortfolioCurrency, rates: FxRatesToPln): number | null {
  const amount = purchase.quantity * purchase.price
  if (currency === base) return amount
  return convertMoney(amount, currency, base, {
    ...rates,
    ...purchase.ratesToPln,
    ...(purchase.fxToPln ? { [currency]: purchase.fxToPln } : {}),
    PLN: 1,
  })
}

function usesTodaysRate(purchase: Purchase, currency: QuoteCurrency, base: PortfolioCurrency): boolean {
  if (currency === base) return false
  return (currency !== 'PLN' && !purchase.fxToPln) || (base !== 'PLN' && !purchase.ratesToPln?.[base])
}

export function calculatePosition(
  entry: WatchlistEntry,
  price: AssetPrice | undefined,
  base: PortfolioCurrency,
  rates: FxRatesToPln
): PositionMetrics | null {
  const purchases = entryPurchases(entry)
  if (!purchases.length || !isUsableQuote(price) || !isQuoteCurrency(price.currency)) return null
  const currency = price.currency
  const value = convertMoney(price.price * purchases.reduce((sum, item) => sum + item.quantity, 0), currency, base, rates)
  let cost = 0
  for (const purchase of purchases) {
    const part = purchaseCost(purchase, currency, base, rates)
    if (part === null) return null
    cost += part
  }
  if (value === null || cost <= 0) return null
  return {
    value,
    cost,
    pnl: value - cost,
    pnlPct: (value - cost) / cost * 100,
    estimatedPurchaseFx: purchases.some(item => usesTodaysRate(item, currency, base)),
  }
}

/** The last close on or before a day. Holidays are short, so an older one means missing data. */
export function closeOn(closes: DailyClose[] | undefined, day: string, maxAgeDays = 10): number | undefined {
  const last = closes?.findLast(item => item.time <= day)
  return last && Date.parse(day) - Date.parse(last.time) <= maxAgeDays * 86_400_000 ? last.close : undefined
}

/** The same lookup for days asked in ascending order, without searching from the start each time. */
function closeCursor(closes: DailyClose[] = []): (day: string) => number | undefined {
  let next = 0
  return day => {
    while (next < closes.length && closes[next].time <= day) next++
    return closes[next - 1]?.close
  }
}

export interface PortfolioHolding {
  currency: QuoteCurrency
  /** Purchases without a date are ignored. */
  purchases: Purchase[]
  closes: DailyClose[]
}

/** Daily value and invested money. Days on which any held asset has no known price or rate are left out. */
export function portfolioHistory(holdings: PortfolioHolding[], fx: FxHistory, base: PortfolioCurrency, rates: FxRatesToPln): PortfolioPoint[] {
  const held = holdings.map(({ currency, purchases, closes }) => ({
    currency,
    purchases: purchases.flatMap(item => item.date ? [{ date: item.date, quantity: item.quantity, cost: purchaseCost(item, currency, base, rates) }] : []),
    closes,
    closeAt: closeCursor(closes),
  })).filter(item => item.purchases.length)
  const start = held.flatMap(item => item.purchases.map(purchase => purchase.date)).sort()[0]
  if (!start) return []

  const usd = closeCursor(fx.USD)
  const eur = closeCursor(fx.EUR)
  const gbp = closeCursor(fx.GBP)
  const days = [...new Set(held.flatMap(item => item.closes.map(close => close.time)))].filter(day => day >= start).sort()

  return days.flatMap(time => {
    const pounds = gbp(time)
    const dayRates: FxRatesToPln = { PLN: 1, USD: usd(time), EUR: eur(time), GBP: pounds, GBX: pounds && pounds / 100 }
    let value = 0
    let cost = 0
    for (const item of held) {
      const close = item.closeAt(time)
      const owned = item.purchases.filter(purchase => purchase.date <= time)
      if (!owned.length) continue
      const worth = close === undefined ? null
        : convertMoney(close * owned.reduce((sum, purchase) => sum + purchase.quantity, 0), item.currency, base, dayRates)
      if (worth === null || owned.some(purchase => purchase.cost === null)) return []
      value += worth
      cost += owned.reduce((sum, purchase) => sum + purchase.cost!, 0)
    }
    return [{ time, value, cost }]
  })
}
