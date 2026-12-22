import { afterEach, expect, it, vi } from 'vitest'
import { chartTime, withLatestQuote } from './chart/chartHelpers'
import { chartRange, cleanSymbol } from './markets'
import { fetchTradingViewPrices } from './adapters/tradingview'
import { fetchYahooRange } from './adapters/yahoo'
import { useStore } from './store/useStore'
import { createPortfolioBackup, parsePortfolioBackup } from './utils/portfolioBackup'
import type { AssetPrice, OHLCBar } from '@/types'

afterEach(() => vi.unstubAllGlobals())

it('keeps the punctuation of index and currency symbols', () => {
  expect(cleanSymbol(' ^gspc,<b>')).toBe('^GSPCB')
  expect(cleanSymbol('usdpln=x')).toBe('USDPLN=X')
})

it('quotes an index that comes without a currency', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [{ s: 'GPW:WIG20', d: ['WIG20', 'WIG20 Index', 4076, 0.07, 0, null, null, 'streaming'] }] })))
  expect(await fetchTradingViewPrices([{ symbol: 'WIG20.WA', type: 'stock' }])).toMatchObject([{ symbol: 'WIG20.WA', name: 'WIG20', price: 4076, currency: 'PLN' }])
})

it('builds daily bars from hourly ones when an index has no daily history', async () => {
  const chart = (timestamp: number[], close: number[]) => Response.json({ chart: { result: [{
    meta: { regularMarketPrice: 12, exchangeTimezoneName: 'Europe/Warsaw' }, timestamp,
    indicators: { quote: [{ open: close, high: close, low: close, close, volume: close }] },
  }] } })
  const day = Date.UTC(2026, 11, 21, 9) / 1000
  vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('interval=1h')
    ? chart([day, day + 3600, day + 86_400], [10, 14, 12]) : chart([day + 86_400], [12])))
  const bars = await fetchYahooRange('WIG20.WA', chartRange('1M'))
  expect(bars).toMatchObject([{ time: '2026-12-21', open: 10, high: 14, low: 10, close: 14, volume: 24 }, { time: '2026-12-22', close: 12 }])
})

it('adds the latest crypto quote to an intraday chart as a time, not a day', () => {
  const bar: OHLCBar = { time: '2026-12-21T23:55:00.000Z', open: 1, high: 1, low: 1, close: 1, quality: 'delayed' }
  const quote = { symbol: 'BTC', type: 'crypto', price: 2, quality: 'delayed', lastUpdated: '2026-12-22T00:03:00.000Z' } as AssetPrice
  const bars = withLatestQuote([bar], quote, '2026-12-22')
  expect(bars[1].time).toBe(quote.lastUpdated)
  expect(typeof chartTime(bars[1].time)).toBe('number')
  expect(chartTime('2026-12-22')).toBe('2026-12-22')
})

it('keeps own lists in a backup and keeps assets when a list is deleted', () => {
  const store = useStore.getState()
  store.createList('Dywidendy')
  store.toggleInList('AAPL', 'Dywidendy')
  const { watchlist, alerts, baseCurrency } = useStore.getState()
  const backup = parsePortfolioBackup(JSON.parse(JSON.stringify(createPortfolioBackup(watchlist, alerts, baseCurrency))))

  store.deleteList('Dywidendy')
  expect(useStore.getState().watchlist.find(entry => entry.symbol === 'AAPL')?.lists).toEqual([])
  store.replacePortfolioState(backup)
  expect(useStore.getState().lists).toEqual(['Dywidendy'])
  expect(useStore.getState().watchlist.find(entry => entry.symbol === 'AAPL')?.lists).toEqual(['Dywidendy'])
})
