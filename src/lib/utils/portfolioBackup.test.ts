import { describe, it, expect } from 'vitest'
import { createPortfolioBackup, parsePortfolioBackup } from './portfolioBackup'
import type { WatchlistEntry, PriceAlert } from '@/types'

describe('parsePortfolioBackup', () => {
  it('round-trips a backup created by createPortfolioBackup', () => {
    const watchlist: WatchlistEntry[] = [
      { symbol: 'AAPL', name: 'Apple Inc.', type: 'stock', quantity: 10, avgPrice: 150 },
    ]
    const alerts: PriceAlert[] = [
      { id: '1', symbol: 'AAPL', targetPrice: 200, direction: 'above', active: true, triggered: false, createdAt: '2026-01-01T00:00:00.000Z' },
    ]
    const backup = createPortfolioBackup(watchlist, alerts, 'USD')
    const parsed = parsePortfolioBackup(JSON.parse(JSON.stringify(backup)))
    expect(parsed.watchlist).toEqual(watchlist)
    expect(parsed.alerts).toEqual(alerts)
    expect(parsed.baseCurrency).toBe('USD')
  })

  it('keeps valid purchases and recomputes the totals from them', () => {
    const { watchlist } = parsePortfolioBackup({ version: 1, watchlist: [{
      symbol: 'AAPL', type: 'stock', quantity: 999, purchases: [
        { date: '2026-02-03', quantity: 1, price: 100, fxToPln: 4, ratesToPln: { USD: 4, XXX: 1 } },
        { date: '2026-02-31', quantity: 1, price: 200 },
        { date: '2026-02-03', quantity: -1, price: 100 },
      ],
    }] })
    expect(watchlist[0]).toMatchObject({ quantity: 2, avgPrice: 150 })
    expect(watchlist[0].purchases).toEqual([
      { quantity: 1, price: 200 },
      { date: '2026-02-03', quantity: 1, price: 100, fxToPln: 4, ratesToPln: { USD: 4 } },
    ])
  })

  it('rejects a non-object payload', () => {
    expect(() => parsePortfolioBackup(null)).toThrow()
    expect(() => parsePortfolioBackup('not json')).toThrow()
  })

  it('rejects a payload with no valid watchlist entries', () => {
    expect(() => parsePortfolioBackup({ watchlist: [{ symbol: '??', type: 'stock' }] })).toThrow()
    expect(() => parsePortfolioBackup({ watchlist: 'not-an-array' })).toThrow()
  })

  it('restores a valid empty watchlist with alerts and the selected currency', () => {
    const alert: PriceAlert = {
      id: 'usd-alert', symbol: 'BTC', targetPrice: 70_000, currency: 'USD', direction: 'above',
      active: true, triggered: false, createdAt: '2026-12-04T00:00:00Z',
    }
    const backup = createPortfolioBackup([], [alert], 'EUR')
    expect(parsePortfolioBackup(backup)).toEqual(backup)
  })

  it('sanitizes symbols and drops entries with an unknown type', () => {
    const result = parsePortfolioBackup({
      watchlist: [
        { symbol: 'aapl<script>', name: 'Apple', type: 'stock' },
        { symbol: 'BAD', name: 'Bad Entry', type: 'not-a-real-type' },
      ],
    })
    expect(result.watchlist).toHaveLength(1)
    expect(result.watchlist[0].symbol).toBe('AAPLSCRIPT')
  })

  it('deduplicates repeated symbols, keeping the first occurrence', () => {
    const result = parsePortfolioBackup({
      watchlist: [
        { symbol: 'BTC', name: 'Bitcoin', type: 'crypto', quantity: 1 },
        { symbol: 'BTC', name: 'Bitcoin Duplicate', type: 'crypto', quantity: 99 },
      ],
    })
    expect(result.watchlist).toHaveLength(1)
    expect(result.watchlist[0].quantity).toBe(1)
  })

  it('drops negative or non-finite numeric fields instead of importing garbage', () => {
    const result = parsePortfolioBackup({
      watchlist: [
        { symbol: 'AAPL', name: 'Apple', type: 'stock', quantity: -5, avgPrice: 'not-a-number' },
      ],
    })
    expect(result.watchlist[0].quantity).toBeUndefined()
    expect(result.watchlist[0].avgPrice).toBeUndefined()
  })

  it('falls back to PLN for an invalid or missing baseCurrency', () => {
    const result = parsePortfolioBackup({
      watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }],
      baseCurrency: 'NOT_A_CURRENCY',
    })
    expect(result.baseCurrency).toBe('PLN')
  })

  it('drops alerts with an invalid direction or non-positive target price', () => {
    const result = parsePortfolioBackup({
      watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }],
      alerts: [
        { symbol: 'AAPL', targetPrice: 100, direction: 'sideways' },
        { symbol: 'AAPL', targetPrice: -50, direction: 'above' },
        { symbol: 'AAPL', targetPrice: 100, direction: 'above' },
      ],
    })
    expect(result.alerts).toHaveLength(1)
  })

  it('restores every symbol and alert from a large dashboard export', () => {
    const watchlist: WatchlistEntry[] = Array.from({ length: 120 }, (_, i) => ({
      symbol: `SYM${i}`,
      name: `Symbol ${i}`,
      type: 'stock',
    }))
    const alerts: PriceAlert[] = Array.from({ length: 220 }, (_, i) => ({
      id: `alert-${i}`, symbol: 'SYM119', targetPrice: 100 + i, currency: 'USD', direction: 'above',
      active: true, triggered: false, createdAt: '2026-12-04T00:00:00.000Z',
    }))
    const backup = createPortfolioBackup(watchlist, alerts, 'EUR')
    expect(parsePortfolioBackup(JSON.parse(JSON.stringify(backup)))).toEqual(backup)
  })

  it('truncates an over-long symbol to 12 characters and name to 100', () => {
    const result = parsePortfolioBackup({
      watchlist: [{ symbol: 'A'.repeat(50), name: 'B'.repeat(200), type: 'stock' }],
    })
    expect(result.watchlist[0].symbol).toHaveLength(12)
    expect(result.watchlist[0].name).toHaveLength(100)
  })

  it('defaults an entry\'s name to its symbol when name is missing', () => {
    const result = parsePortfolioBackup({ watchlist: [{ symbol: 'AAPL', type: 'stock' }] })
    expect(result.watchlist[0].name).toBe('AAPL')
  })

  it('keeps coinId only when it is a string, truncated to 100 chars', () => {
    const result = parsePortfolioBackup({
      watchlist: [
        { symbol: 'BTC', name: 'Bitcoin', type: 'crypto', coinId: 'bitcoin' },
        { symbol: 'ETH', name: 'Ethereum', type: 'crypto', coinId: 12345 },
      ],
    })
    const btc = result.watchlist.find(w => w.symbol === 'BTC')
    const eth = result.watchlist.find(w => w.symbol === 'ETH')
    expect(btc?.coinId).toBe('bitcoin')
    expect(eth?.coinId).toBeUndefined()
  })

  it('drops a watchlist entry that is not an object (e.g. a bare string or null)', () => {
    const result = parsePortfolioBackup({
      watchlist: ['not-an-object', null, { symbol: 'AAPL', name: 'Apple', type: 'stock' }],
    })
    expect(result.watchlist).toHaveLength(1)
  })

  it('generates a fallback id and createdAt for an alert missing them', () => {
    const result = parsePortfolioBackup({
      watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }],
      alerts: [{ symbol: 'AAPL', targetPrice: 100, direction: 'above' }],
    })
    expect(result.alerts[0].id).toContain('import-')
    expect(Number.isNaN(new Date(result.alerts[0].createdAt).getTime())).toBe(false)
  })

  it('preserves an explicit alert id, createdAt, active:false, and triggered:true', () => {
    const result = parsePortfolioBackup({
      watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }],
      alerts: [{
        id: 'my-id', symbol: 'AAPL', targetPrice: 100, direction: 'above',
        active: false, triggered: true, createdAt: '2020-01-01T00:00:00.000Z',
      }],
    })
    expect(result.alerts[0]).toMatchObject({
      id: 'my-id', active: false, triggered: true, createdAt: '2020-01-01T00:00:00.000Z',
    })
  })

  it('defaults an alert to active:true when the field is missing entirely', () => {
    const result = parsePortfolioBackup({
      watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }],
      alerts: [{ symbol: 'AAPL', targetPrice: 100, direction: 'above' }],
    })
    expect(result.alerts[0].active).toBe(true)
  })

  it('preserves a valid string exportedAt, and fabricates one when missing', () => {
    const withDate = parsePortfolioBackup({
      watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }],
      exportedAt: '2020-06-15T00:00:00.000Z',
    })
    expect(withDate.exportedAt).toBe('2020-06-15T00:00:00.000Z')

    const withoutDate = parsePortfolioBackup({ watchlist: [{ symbol: 'AAPL', name: 'Apple', type: 'stock' }] })
    expect(Number.isNaN(new Date(withoutDate.exportedAt).getTime())).toBe(false)
  })

  it('createPortfolioBackup stamps version 1 and the current time', () => {
    const backup = createPortfolioBackup([], [], 'PLN')
    expect(backup.version).toBe(1)
    expect(Number.isNaN(new Date(backup.exportedAt).getTime())).toBe(false)
  })
})

it('keeps sales and refuses a file that sells more than was bought', () => {
  const file = (quantity: number) => ({ version: 1, baseCurrency: 'PLN', alerts: [], watchlist: [{
    symbol: 'PKN.WA', name: 'ORLEN', type: 'stock',
    purchases: [{ date: '2026-01-05', quantity: 5, price: 80, fee: 4 }], sales: [{ date: '2026-02-05', quantity, price: 90 }],
  }] })
  expect(parsePortfolioBackup(file(2)).watchlist[0]).toMatchObject({ quantity: 3, purchases: [{ fee: 4 }], sales: [{ date: '2026-02-05', quantity: 2, price: 90 }] })
  expect(() => parsePortfolioBackup(file(6))).toThrow('PKN.WA')
})

it('keeps a supported quote currency and drops anything else', () => {
  const currencies = parsePortfolioBackup({ watchlist: [
    { symbol: 'VOD', type: 'stock', currency: 'GBX' }, { symbol: 'AAPL', type: 'stock', currency: 'XXX' }, { symbol: 'MSFT', type: 'stock', currency: 5 }, { symbol: 'TSLA', type: 'stock' },
  ] }).watchlist.map(entry => entry.currency)
  expect(currencies).toEqual(['GBX', undefined, undefined, undefined])
})
