import { describe, expect, it } from 'vitest'
import type { AssetPrice, WatchlistEntry } from '@/types'
import type { FxRatesToPln } from './currency'
import { calculatePosition, closeOn, dividendIncome, entryCurrency, entryPurchases, estimatedSaleFx, historyRange, portfolioHistory, transactionFields, matchSales, realizedGain, marketComparison, totalGain, wholeShares } from './portfolio'

const entry: WatchlistEntry = { symbol: 'AAPL', name: 'Apple', type: 'stock' }
const quote = { symbol: 'AAPL', price: 150, currency: 'USD', quality: 'delayed' } as AssetPrice
const rates: FxRatesToPln = { PLN: 1, USD: 4, EUR: 4.4 }
const first = { date: '2026-01-02', quantity: 1, price: 100, fxToPln: 5, ratesToPln: { EUR: 5 } }
const second = { date: '2026-01-06', quantity: 3, price: 120, fxToPln: 4.5, ratesToPln: { EUR: 4.5 } }

describe('purchases', () => {
  it('derives quantity, average price and rate with the exact total cost', () => {
    const fields = transactionFields([second, first])
    expect(fields.purchases).toEqual([first, second])
    expect(fields).toMatchObject({ quantity: 4, avgPrice: 115 })
    expect(4 * 115 * fields.purchaseFxRateToPln!).toBeCloseTo(100 * 5 + 360 * 4.5)
    expect(transactionFields([]).quantity).toBeUndefined()
  })

  it('treats a position saved without dates as one purchase', () => {
    expect(entryPurchases({ ...entry, quantity: 2, avgPrice: 10 })).toEqual([{ quantity: 2, price: 10 }])
    expect(entryPurchases({ ...entry, quantity: 0, avgPrice: 0 })).toEqual([])
  })

  it('counts the cost at purchase-day rates in every portfolio currency', () => {
    const owned = { ...entry, ...transactionFields([first, second]) }
    expect(calculatePosition(owned, quote, 'PLN', rates)).toMatchObject({ value: 2400, cost: 2120, estimatedPurchaseFx: false })
    // The same currency needs no rates at all.
    expect(calculatePosition(owned, quote, 'USD', rates)).toMatchObject({ value: 600, cost: 460, pnl: 140 })
    expect(calculatePosition(owned, quote, 'EUR', rates)?.cost).toBeCloseTo(100 + 360)
    expect(calculatePosition({ ...entry, quantity: 1, avgPrice: 100 }, quote, 'PLN', rates)).toMatchObject({ cost: 400, estimatedPurchaseFx: true })
  })
})

describe('closeOn', () => {
  const closes = [{ time: '2026-01-02', close: 1 }, { time: '2026-01-05', close: 2 }]
  it('uses the previous session on a day off, but not one from long ago', () => {
    expect(closeOn(closes, '2026-01-04')).toBe(1)
    expect(closeOn(closes, '2026-01-01')).toBeUndefined()
    expect(closeOn(closes, '2026-03-01')).toBeUndefined()
  })
})

describe('portfolioHistory', () => {
  const closes = [{ time: '2026-01-01', close: 90 }, { time: '2026-01-02', close: 100 }, { time: '2026-01-05', close: 110 }, { time: '2026-01-06', close: 120 }]
  const fx = { USD: [{ time: '2026-01-01', close: 5 }, { time: '2026-01-06', close: 4.5 }] }

  it('starts at the first purchase and adds later ones on their day', () => {
    expect(portfolioHistory([{ currency: 'USD', purchases: [first, second], closes }], fx, 'PLN', rates)).toEqual([
      { time: '2026-01-02', value: 500, cost: 500, realized: 0 },
      { time: '2026-01-05', value: 550, cost: 500, realized: 0 },
      { time: '2026-01-06', value: 4 * 120 * 4.5, cost: 500 + 1620, realized: 0 },
    ])
  })

  it('carries the last close over days when only another market trades', () => {
    const coin = { currency: 'PLN' as const, purchases: [{ date: '2026-01-02', quantity: 1, price: 10 }], closes: [{ time: '2026-01-02', close: 10 }, { time: '2026-01-03', close: 20 }] }
    const history = portfolioHistory([{ currency: 'USD', purchases: [first], closes }, coin], fx, 'PLN', rates)
    expect(history.find(point => point.time === '2026-01-03')).toEqual({ time: '2026-01-03', value: 520, cost: 510, realized: 0 })
  })

  it('leaves out days without a price instead of showing a fake drop', () => {
    const unlisted = { currency: 'PLN' as const, purchases: [{ date: '2026-01-02', quantity: 1, price: 10 }], closes: [{ time: '2026-01-06', close: 10 }] }
    expect(portfolioHistory([{ currency: 'USD', purchases: [first], closes }, unlisted], fx, 'PLN', rates).map(point => point.time)).toEqual(['2026-01-06'])
    expect(portfolioHistory([{ currency: 'USD', purchases: [{ quantity: 1, price: 1 }], closes }], fx, 'PLN', rates)).toEqual([])
  })
})

describe('sales', () => {
  const buys = [{ date: '2026-01-05', quantity: 10, price: 100, fxToPln: 4 }, { date: '2026-02-05', quantity: 10, price: 200, fxToPln: 4 }]
  const sale = { date: '2026-03-05', quantity: 15, price: 300, fxToPln: 5 }
  const entry = { symbol: 'X', name: 'X', type: 'stock' as const, ...transactionFields(buys, [sale]) }

  it('sells the oldest units first and keeps the cost of the rest', () => {
    expect(entry).toMatchObject({ quantity: 5, avgPrice: 200, purchaseFxRateToPln: 4 })
    // Received 15 * 300 * 5, paid (10 * 100 + 5 * 200) * 4.
    expect(realizedGain(entry, 'USD', 'PLN', { PLN: 1, USD: 9 })).toBe(22500 - 8000)
  })

  it('rejects selling more than was owned on that day', () => {
    expect(matchSales(buys, [{ ...sale, quantity: 21 }])).toBeNull()
    expect(matchSales(buys, [{ ...sale, date: '2026-01-10', quantity: 11 }])).toBeNull()
  })

  it('leaves nothing after selling fractions that do not add up exactly', () => {
    const parts = [0.1, 0.2].map(quantity => ({ date: '2026-01-05', quantity, price: 1 }))
    expect(transactionFields(parts, [{ date: '2026-01-06', quantity: 0.3, price: 2 }]).quantity).toBeUndefined()
  })

  it('keeps the gain in the history after the units are gone', () => {
    const closes = [{ time: '2026-01-05', close: 100 }, { time: '2026-01-06', close: 150 }, { time: '2026-01-07', close: 170 }]
    expect(portfolioHistory([{
      currency: 'PLN', closes,
      purchases: [{ date: '2026-01-05', quantity: 2, price: 100 }],
      sales: [{ date: '2026-01-07', quantity: 2, price: 160 }],
    }], {}, 'PLN', { PLN: 1 })).toEqual([
      { time: '2026-01-05', value: 200, cost: 200, realized: 0 },
      { time: '2026-01-06', value: 300, cost: 200, realized: 0 },
      { time: '2026-01-07', value: 0, cost: 0, realized: 120 },
    ])
  })
})

describe('commissions and dividends', () => {
  const rates = { PLN: 1 as const, USD: 4 }

  it('adds commissions to the cost, takes them from sales and splits them by units', () => {
    const purchases = [{ date: '2026-01-05', quantity: 10, price: 100, fee: 10 }]
    const sales = [{ date: '2026-02-05', quantity: 4, price: 150, fee: 3 }]
    const entry = { symbol: 'X', name: 'X', type: 'stock' as const, ...transactionFields(purchases, sales) }
    expect(realizedGain(entry, 'PLN', 'PLN', rates)).toBeCloseTo(600 - 3 - 404)
    expect(matchSales(purchases, sales)?.[1].purchase).toMatchObject({ quantity: 6, fee: 6 })
  })

  it('pays dividends only for units bought before the day and not sold earlier', () => {
    const holding = {
      currency: 'USD' as const,
      purchases: [{ date: '2026-01-05', quantity: 10, price: 1 }, { date: '2026-01-07', quantity: 5, price: 1 }],
      sales: [{ date: '2026-01-06', quantity: 2, price: 1 }, { date: '2026-01-07', quantity: 3, price: 1 }],
      closes: [{ time: '2026-01-05', close: 1, dividend: 9 }, { time: '2026-01-07', close: 1, dividend: 0.5 }],
    }
    // Sold on the 6th: 2. Sold on the 7th keep the dividend; bought on the 7th do not get it.
    expect(dividendIncome(holding, { USD: [{ time: '2026-01-07', close: 3 }] }, 'PLN', rates))
      .toEqual([{ date: '2026-01-07', quantity: 8, perShare: 0.5, amount: 12 }])
    expect(portfolioHistory([{ ...holding, currency: 'PLN', sales: [] }], {}, 'PLN', rates).map(point => point.realized)).toEqual([0, 5])
  })
})

describe('marketComparison', () => {
  const point = (time: string, value: number, cost: number, realized = 0) => ({ time, value, cost, realized })
  const index = (...closes: number[]) => ({ currency: 'PLN' as const, closes: closes.map((close, i) => ({ time: `2026-01-0${i + 1}`, close })) })

  it('puts the same money into the index on the same days', () => {
    const points = [point('2026-01-01', 1010, 1000), point('2026-01-02', 1600, 1500), point('2026-01-03', 1500, 1500)]
    expect(marketComparison(points, index(100, 110, 121), {}, 'PLN', true)).toEqual([
      { value: 1000, gain: 0 }, { value: expect.closeTo(1600), gain: expect.closeTo(100) }, { value: expect.closeTo(1760), gain: expect.closeTo(260) },
    ])
    expect(marketComparison(points, index(100, 110, 121), {}, 'PLN', false)![0]).toEqual({ value: 1010, gain: 0 })
  })

  it('takes the same share out, also after everything was sold with a large gain', () => {
    const points = [point('2026-01-01', 1000, 1000), point('2026-01-02', 1500, 500, 1000), point('2026-01-03', 0, 0, 2000), point('2026-01-04', 0, 0, 2000)]
    expect(points.map(totalGain)).toEqual([0, 2000, 2000, 2000])
    const market = marketComparison(points, index(100, 110, 110, 220), {}, 'PLN', true)!
    expect(market[1]).toEqual({ value: expect.closeTo(550), gain: expect.closeTo(100) })
    expect(market[3]).toEqual({ value: expect.closeTo(0), gain: expect.closeTo(100) })
  })

  it('gives nothing when the index or its currency rate is unknown at the start', () => {
    const points = [point('2025-12-31', 1000, 1000), point('2026-01-02', 1500, 1000)]
    expect(marketComparison(points, index(100, 110), {}, 'PLN', true)).toBeNull()
    expect(marketComparison(points.slice(1), { ...index(100, 110), currency: 'USD' }, {}, 'PLN', true)).toBeNull()
  })
})

describe('historyRange', () => {
  const history = ['2025-12-29', '2025-12-30', '2026-01-02', '2026-01-05'].map((time, i) => ({ time, value: 100 + i, cost: 100, realized: 0 }))

  it('starts from the last close before a day on which markets were closed', () => {
    expect(historyRange(history, '2025-12-31', '2025-12-29')).toEqual({ points: history.slice(1), fromStart: false })
  })

  it('counts from the purchase cost when the portfolio began inside the range, as for the whole history', () => {
    expect(historyRange(history.slice(2), '2025-12-31', '2026-01-02')).toEqual({ points: history.slice(2), fromStart: true })
    expect(historyRange(history, '', '2025-12-29')).toEqual({ points: history, fromStart: true })
  })

  it('does not count from the cost of a purchase older than the range when prices are known only from a later day', () => {
    expect(historyRange(history.slice(2), '2025-12-31', '2024-05-01').fromStart).toBe(false)
    expect(historyRange([], '2025-12-31', '2024-05-01').points).toEqual([])
  })
})

describe('sold positions without a quote', () => {
  const purchases = [{ date: '2026-01-02', quantity: 1, price: 100, fxToPln: 4 }]
  const sales = [{ date: '2026-01-06', quantity: 1, price: 150 }]

  it('use the currency saved with the transactions, but held ones need a quote', () => {
    const sold = { ...entry, purchases, sales, currency: 'USD' }
    expect(entryCurrency(sold, undefined)).toBe('USD')
    expect(entryCurrency({ ...sold, currency: undefined }, undefined)).toBeUndefined()
    expect(entryCurrency({ ...sold, sales: undefined }, undefined)).toBeUndefined()
    expect(entryCurrency(sold, { ...quote, currency: 'EUR' })).toBe('EUR')
  })

  it('report a gain counted at the rate of today', () => {
    expect(estimatedSaleFx({ ...entry, purchases, sales }, 'USD', 'PLN')).toBe(true)
    expect(estimatedSaleFx({ ...entry, purchases, sales: [{ ...sales[0], fxToPln: 4 }] }, 'USD', 'PLN')).toBe(false)
    expect(estimatedSaleFx({ ...entry, purchases: [{ ...purchases[0], fxToPln: undefined }] }, 'USD', 'PLN')).toBe(false)
  })
})

it('rounds shares so that they add up to 100', () => {
  expect(wholeShares([1, 1, 1])).toEqual([34, 33, 33])
  expect(wholeShares([996, 4])).toEqual([100, 0])
  expect(wholeShares([12.5, 12.5, 75]).reduce((sum, share) => sum + share)).toBe(100)
  expect(wholeShares([0])).toEqual([0])
  expect(wholeShares([])).toEqual([])
})
