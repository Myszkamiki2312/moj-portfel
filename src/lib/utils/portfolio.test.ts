import { describe, expect, it } from 'vitest'
import type { AssetPrice, WatchlistEntry } from '@/types'
import type { FxRatesToPln } from './currency'
import { calculatePosition, closeOn, entryPurchases, portfolioHistory, purchaseFields } from './portfolio'

const entry: WatchlistEntry = { symbol: 'AAPL', name: 'Apple', type: 'stock' }
const quote = { symbol: 'AAPL', price: 150, currency: 'USD', quality: 'delayed' } as AssetPrice
const rates: FxRatesToPln = { PLN: 1, USD: 4, EUR: 4.4 }
const first = { date: '2026-01-02', quantity: 1, price: 100, fxToPln: 5, ratesToPln: { EUR: 5 } }
const second = { date: '2026-01-06', quantity: 3, price: 120, fxToPln: 4.5, ratesToPln: { EUR: 4.5 } }

describe('purchases', () => {
  it('derives quantity, average price and rate with the exact total cost', () => {
    const fields = purchaseFields([second, first])
    expect(fields.purchases).toEqual([first, second])
    expect(fields).toMatchObject({ quantity: 4, avgPrice: 115 })
    expect(4 * 115 * fields.purchaseFxRateToPln!).toBeCloseTo(100 * 5 + 360 * 4.5)
    expect(purchaseFields([]).quantity).toBeUndefined()
  })

  it('treats a position saved without dates as one purchase', () => {
    expect(entryPurchases({ ...entry, quantity: 2, avgPrice: 10 })).toEqual([{ quantity: 2, price: 10 }])
    expect(entryPurchases({ ...entry, quantity: 0, avgPrice: 0 })).toEqual([])
  })

  it('counts the cost at purchase-day rates in every portfolio currency', () => {
    const owned = { ...entry, ...purchaseFields([first, second]) }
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
      { time: '2026-01-02', value: 500, cost: 500 },
      { time: '2026-01-05', value: 550, cost: 500 },
      { time: '2026-01-06', value: 4 * 120 * 4.5, cost: 500 + 1620 },
    ])
  })

  it('carries the last close over days when only another market trades', () => {
    const coin = { currency: 'PLN' as const, purchases: [{ date: '2026-01-02', quantity: 1, price: 10 }], closes: [{ time: '2026-01-02', close: 10 }, { time: '2026-01-03', close: 20 }] }
    const history = portfolioHistory([{ currency: 'USD', purchases: [first], closes }, coin], fx, 'PLN', rates)
    expect(history.find(point => point.time === '2026-01-03')).toEqual({ time: '2026-01-03', value: 520, cost: 510 })
  })

  it('leaves out days without a price instead of showing a fake drop', () => {
    const unlisted = { currency: 'PLN' as const, purchases: [{ date: '2026-01-02', quantity: 1, price: 10 }], closes: [{ time: '2026-01-06', close: 10 }] }
    expect(portfolioHistory([{ currency: 'USD', purchases: [first], closes }, unlisted], fx, 'PLN', rates).map(point => point.time)).toEqual(['2026-01-06'])
    expect(portfolioHistory([{ currency: 'USD', purchases: [{ quantity: 1, price: 1 }], closes }], fx, 'PLN', rates)).toEqual([])
  })
})
