import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const KEY = 'bloomberg-dashboard'
const bought = { purchases: [{ date: '2026-12-01', quantity: 1, price: 100 }], quantity: 1, avgPrice: 100 }

/** Every import is a tab with its own memory; all of them share localStorage and this window. */
async function openTab() {
  vi.resetModules()
  return (await import('./useStore')).useStore
}

/** Sends storage events as a browser does, once for each changed value, and counts them. */
function deliverEvents(limit = 10): number {
  let count = 0
  let seen: string | null = null
  while (localStorage.getItem(KEY) !== seen && count < limit) {
    seen = localStorage.getItem(KEY)
    count++
    window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: seen }))
  }
  return count
}

beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())

it('keeps a purchase from one tab after the other tab saves', async () => {
  const [a, b] = [await openTab(), await openTab()]
  a.getState().updateWatchlistEntry({ symbol: 'BTC', type: 'crypto' }, bought)
  deliverEvents()
  b.getState().createList('Moja')
  deliverEvents()

  for (const tab of [a, b, await openTab()]) {
    expect(tab.getState().watchlist.find(entry => entry.symbol === 'BTC')?.purchases).toEqual(bought.purchases)
    expect(tab.getState().lists).toEqual(['Moja'])
  }
})

it('keeps the selected asset of each tab without answering forever', async () => {
  const [a, b] = [await openTab(), await openTab()]
  a.getState().setSelectedSymbol('AAPL', 'stock')
  b.getState().setSelectedSymbol('TSLA', 'stock')
  a.getState().updateWatchlistEntry({ symbol: 'BTC', type: 'crypto' }, bought)

  expect(deliverEvents()).toBeLessThanOrEqual(2)
  expect(a.getState().selectedSymbol).toBe('AAPL')
  expect(b.getState().selectedSymbol).toBe('TSLA')
  expect(b.getState().watchlist[0].purchases).toEqual(bought.purchases)
})

it('catches up when a frozen page returns and ignores a damaged or older copy', async () => {
  const [a, b] = [await openTab(), await openTab()]
  a.getState().updateWatchlistEntry({ symbol: 'BTC', type: 'crypto' }, bought)
  window.dispatchEvent(new Event('pageshow'))
  expect(b.getState().watchlist[0].purchases).toEqual(bought.purchases)

  localStorage.setItem(KEY, '{')
  window.dispatchEvent(new Event('pageshow'))
  localStorage.setItem(KEY, JSON.stringify({ state: { watchlist: b.getState().watchlist, selectedSymbol: 'BTC' }, version: 0 }))
  window.dispatchEvent(new Event('pageshow'))
  expect(b.getState().watchlist[0].purchases).toEqual(bought.purchases)
  expect(b.getState().lists).toEqual([])
})

it('never writes one type into an entry of another type', async () => {
  const store = await openTab()
  const before = store.getState().watchlist
  expect(store.getState().addToWatchlist({ symbol: 'BTC', name: 'Grayscale Bitcoin Mini Trust', type: 'stock' })).toBe(false)
  store.getState().updateWatchlistEntry({ symbol: 'BTC', type: 'stock' }, bought)
  expect(store.getState().watchlist).toEqual(before)
  expect(store.getState().addToWatchlist({ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' })).toBe(true)
  expect(store.getState().addToWatchlist({ symbol: 'PKN', name: 'Orlen', type: 'stock' })).toBe(true)
})
