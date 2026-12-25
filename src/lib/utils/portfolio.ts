import type { AssetPrice, DailyClose, PortfolioCurrency, Purchase, Sale, WatchlistEntry } from '@/types'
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
  /** What the units held on that day were bought for. */
  cost: number
  /** Gain on units sold and dividends up to that day. */
  realized: number
}

/** Units bought together and, unless still held, sold together. */
interface Lot {
  purchase: Purchase
  sale?: Sale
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

/** Removing an asset also deletes its transactions, so ask first when there are any. */
export function confirmRemoval(entry: WatchlistEntry): boolean {
  return !entryPurchases(entry).length || window.confirm(`Usunąć ${entry.name}? Znikną też zapisane zakupy i sprzedaże.`)
}

export interface DividendIncome {
  date: string
  quantity: number
  perShare: number
  /** In the portfolio currency at the rate of that day, before tax. */
  amount: number
}

const byDate = (a: Purchase, b: Purchase) => (a.date ?? '').localeCompare(b.date ?? '')

/** Some units of a transaction, with their share of its commission. */
function part<T extends Purchase>(item: T, quantity: number): T {
  return { ...item, quantity, ...(item.fee ? { fee: item.fee * quantity / item.quantity } : {}) }
}

/**
 * Splits purchases into sold and held units; the oldest are sold first. Undated purchases count as the oldest.
 * Null when more was sold than owned on the day of a sale.
 */
export function matchSales(purchases: Purchase[], sales: Sale[] = []): Lot[] | null {
  const open = [...purchases].sort(byDate)
  const lots: Lot[] = []
  for (const sale of [...sales].sort(byDate)) {
    let left = sale.quantity
    // Fractions such as 0.1 + 0.2 do not add up exactly.
    const dust = sale.quantity * 1e-9
    for (const [i, item] of open.entries()) {
      if (left <= dust) break
      if ((item.date ?? '') > sale.date || item.quantity <= 0) continue
      const quantity = Math.min(item.quantity, left)
      lots.push({ purchase: part(item, quantity), sale: part(sale, quantity) })
      open[i] = part(item, item.quantity - quantity <= dust ? 0 : item.quantity - quantity)
      left -= quantity
    }
    if (left > dust) return null
  }
  return [...lots, ...open.filter(item => item.quantity > 0).map(purchase => ({ purchase }))]
}

/** Purchases, or the parts of them, that are still held. */
export function heldPurchases(entry: WatchlistEntry): Purchase[] {
  return (matchSales(entryPurchases(entry), entry.sales) ?? []).flatMap(lot => lot.sale ? [] : [lot.purchase])
}

/** Entry fields for purchases and sales, with the totals that follow from them. */
export function transactionFields(purchases: Purchase[], sales: Sale[] = []): Pick<WatchlistEntry, 'purchases' | 'sales' | 'quantity' | 'avgPrice' | 'purchaseFxRateToPln'> {
  if (!purchases.length) return { purchases: undefined, sales: undefined, quantity: undefined, avgPrice: undefined, purchaseFxRateToPln: undefined }
  const held = heldPurchases({ symbol: '', name: '', type: 'stock', purchases, sales })
  const quantity = held.reduce((sum, item) => sum + item.quantity, 0)
  const cost = held.reduce((sum, item) => sum + item.quantity * item.price, 0)
  return {
    purchases: [...purchases].sort(byDate),
    sales: sales.length ? [...sales].sort(byDate) : undefined,
    quantity: quantity || undefined,
    avgPrice: quantity ? cost / quantity : undefined,
    purchaseFxRateToPln: held.length && held.every(item => item.fxToPln)
      ? held.reduce((sum, item) => sum + item.quantity * item.price * item.fxToPln!, 0) / cost
      : undefined,
  }
}

/** Money paid for a purchase, with its commission, in the portfolio currency at the rates of its day; today's rates fill in for missing ones. */
export function purchaseCost(purchase: Purchase, currency: QuoteCurrency, base: PortfolioCurrency, rates: FxRatesToPln): number | null {
  const amount = purchase.quantity * purchase.price + (purchase.fee ?? 0)
  if (currency === base) return amount
  return convertMoney(amount, currency, base, {
    ...rates,
    ...purchase.ratesToPln,
    ...(purchase.fxToPln ? { [currency]: purchase.fxToPln } : {}),
    PLN: 1,
  })
}

/** Money received for a sale after its commission. */
function saleProceeds(sale: Sale, currency: QuoteCurrency, base: PortfolioCurrency, rates: FxRatesToPln): number | null {
  return purchaseCost({ ...sale, fee: -(sale.fee ?? 0) }, currency, base, rates)
}

function usesTodaysRate(purchase: Purchase, currency: QuoteCurrency, base: PortfolioCurrency): boolean {
  if (currency === base) return false
  return (currency !== 'PLN' && !purchase.fxToPln) || (base !== 'PLN' && !purchase.ratesToPln?.[base])
}

/** Whether the gain on sold units was counted at today's rate, because a purchase or a sale has no rate of its day. */
export function estimatedSaleFx(entry: WatchlistEntry, currency: QuoteCurrency, base: PortfolioCurrency): boolean {
  return (matchSales(entryPurchases(entry), entry.sales) ?? [])
    .some(({ purchase, sale }) => sale && (usesTodaysRate(purchase, currency, base) || usesTodaysRate(sale, currency, base)))
}

/** Currency of the transactions. A sold asset may have no quote any more, so the currency saved with them counts there. */
export function entryCurrency(entry: WatchlistEntry, quote: AssetPrice | undefined): QuoteCurrency | undefined {
  const currency = isUsableQuote(quote) ? quote.currency : heldPurchases(entry).length ? undefined : entry.currency
  return isQuoteCurrency(currency) ? currency : undefined
}

/** Whole percentages of a total that add up to 100: the largest remainders are rounded up. */
export function wholeShares(parts: number[]): number[] {
  const total = parts.reduce((sum, part) => sum + part, 0)
  if (!(total > 0)) return parts.map(() => 0)
  const exact = parts.map(part => part / total * 100)
  const shares = exact.map(Math.floor)
  const missing = 100 - shares.reduce((sum, share) => sum + share, 0)
  exact.map((share, i) => ({ i, rest: share - shares[i] })).sort((a, b) => b.rest - a.rest).slice(0, missing)
    .forEach(({ i }) => { shares[i]++ })
  return shares
}

/** Gain on sold units, or null when a rate is missing. */
export function realizedGain(entry: WatchlistEntry, currency: QuoteCurrency, base: PortfolioCurrency, rates: FxRatesToPln): number | null {
  let gain = 0
  for (const { purchase, sale } of matchSales(entryPurchases(entry), entry.sales) ?? []) {
    if (!sale) continue
    const received = saleProceeds(sale, currency, base, rates)
    const paid = purchaseCost(purchase, currency, base, rates)
    if (received === null || paid === null) return null
    gain += received - paid
  }
  return gain
}

export function calculatePosition(
  entry: WatchlistEntry,
  price: AssetPrice | undefined,
  base: PortfolioCurrency,
  rates: FxRatesToPln
): PositionMetrics | null {
  const purchases = heldPurchases(entry)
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
  sales?: Sale[]
  closes: DailyClose[]
}

/** Dividends of units bought before the day the share trades without them; undated purchases are ignored. */
export function dividendIncome({ currency, purchases, sales, closes }: PortfolioHolding, fx: FxHistory, base: PortfolioCurrency, rates: FxRatesToPln): DividendIncome[] {
  const lots = matchSales(purchases, sales) ?? []
  return closes.flatMap(({ time, dividend }) => {
    if (!dividend) return []
    const quantity = lots
      .filter(({ purchase, sale }) => purchase.date && purchase.date < time && (!sale || sale.date >= time))
      .reduce((sum, lot) => sum + lot.purchase.quantity, 0)
    if (!quantity) return []
    const pounds = closeOn(fx.GBP, time) ?? rates.GBP
    const amount = convertMoney(quantity * dividend, currency, base, {
      PLN: 1, USD: closeOn(fx.USD, time) ?? rates.USD, EUR: closeOn(fx.EUR, time) ?? rates.EUR, GBP: pounds, GBX: pounds && pounds / 100,
    })
    return amount === null ? [] : [{ date: time, quantity, perShare: dividend, amount }]
  })
}

/** Daily value, cost of what was held and gain on what was sold, with dividends. Days on which any held asset has no known price or rate are left out. */
export function portfolioHistory(holdings: PortfolioHolding[], fx: FxHistory, base: PortfolioCurrency, rates: FxRatesToPln): PortfolioPoint[] {
  const held = holdings.map(({ currency, purchases, sales, closes }) => ({
    currency,
    dividends: dividendIncome({ currency, purchases, sales, closes }, fx, base, rates),
    lots: (matchSales(purchases, sales) ?? []).flatMap(({ purchase, sale }) => purchase.date ? [{
      bought: purchase.date,
      sold: sale?.date,
      quantity: purchase.quantity,
      cost: purchaseCost(purchase, currency, base, rates),
      received: sale ? saleProceeds(sale, currency, base, rates) : 0,
    }] : []),
    closes,
    closeAt: closeCursor(closes),
  })).filter(item => item.lots.length)
  const start = held.flatMap(item => item.lots.map(lot => lot.bought)).sort()[0]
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
    let realized = 0
    for (const item of held) {
      const close = item.closeAt(time)
      const known = item.lots.filter(lot => lot.bought <= time)
      if (known.some(lot => lot.cost === null || lot.received === null)) return []
      const owned = known.filter(lot => !lot.sold || lot.sold > time)
      realized += known.reduce((sum, lot) => lot.sold && lot.sold <= time ? sum + lot.received! - lot.cost! : sum, 0)
      realized += item.dividends.reduce((sum, paid) => paid.date <= time ? sum + paid.amount : sum, 0)
      if (!owned.length) continue
      const worth = close === undefined ? null
        : convertMoney(close * owned.reduce((sum, lot) => sum + lot.quantity, 0), item.currency, base, dayRates)
      if (worth === null) return []
      value += worth
      cost += owned.reduce((sum, lot) => sum + lot.cost!, 0)
    }
    return [{ time, value, cost, realized }]
  })
}

export interface MarketPoint {
  /** What the money still invested would be worth in the index. */
  value: number
  /** Gain since the first point, with what was taken out on the way. */
  gain: number
}

/**
 * The part of the history that shows a range. It begins at the last close known on the start day, which may be older when markets were closed.
 * `fromStart` is true when the portfolio began inside the range, so its result counts from the purchase cost, as for the whole history.
 */
export function historyRange(history: PortfolioPoint[], start: string, firstPurchase: string): { points: PortfolioPoint[]; fromStart: boolean } {
  const first = Math.max(0, history.findLastIndex(point => point.time <= start))
  // Prices can be known only from a later day than the first purchase, which then lies before the range.
  return { points: history.slice(first), fromStart: first === 0 && firstPurchase >= start }
}

/** Gain on everything up to that day: held, sold and paid out. Money paid in is not a gain. */
export function totalGain(point: PortfolioPoint): number {
  return point.value - point.cost + point.realized
}

/**
 * The same money put into an index on the same days. Money taken out of the portfolio, as a sale or a dividend,
 * takes the same share out of the index, so a good sale cannot leave the index below zero.
 * `fromStart` counts from the purchase price of the first day instead of its close. Null when the index has no data.
 */
export function marketComparison(
  points: PortfolioPoint[], index: { currency: QuoteCurrency; closes: DailyClose[] }, fx: FxHistory, base: PortfolioCurrency, fromStart: boolean
): MarketPoint[] | null {
  const closeAt = closeCursor(index.closes)
  const [usd, eur, gbp] = [closeCursor(fx.USD), closeCursor(fx.EUR), closeCursor(fx.GBP)]
  const result: MarketPoint[] = []
  let value = 0
  let paidIn = 0
  let takenOut = 0
  let level = 0
  for (const [i, point] of points.entries()) {
    const close = closeAt(point.time)
    const pounds = gbp(point.time)
    const now = close === undefined ? null
      : convertMoney(close, index.currency, base, { PLN: 1, USD: usd(point.time), EUR: eur(point.time), GBP: pounds, GBX: pounds && pounds / 100 })
    if (!now) return null
    if (i === 0) {
      value = paidIn = Math.max(0, fromStart ? point.cost - point.realized : point.value)
    } else {
      const before = points[i - 1]
      const flow = point.value - before.value - (totalGain(point) - totalGain(before))
      value *= now / level
      if (flow >= 0) {
        value += flow
        paidIn += flow
      } else {
        const out = value * Math.min(1, -flow / (point.value - flow))
        value -= out
        takenOut += out
      }
    }
    level = now
    result.push({ value, gain: value + takenOut - paidIn })
  }
  return result
}
