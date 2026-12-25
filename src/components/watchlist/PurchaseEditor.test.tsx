import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import type { AssetPrice, Purchase, WatchlistEntry } from '@/types'
import PurchaseEditor from './PurchaseEditor'

const first: Purchase = { date: '2026-01-05', quantity: 1, price: 100, fxToPln: 4, ratesToPln: { USD: 4, EUR: 4.3 } }
const second: Purchase = { date: '2026-02-05', quantity: 2, price: 200, fxToPln: 4 }
const quote: AssetPrice = { symbol: 'AAPL', name: 'Apple', type: 'stock', price: 250, currency: 'USD', change24h: 0, changePercent24h: 0, turnover24h: 0, marketCap: 0, lastUpdated: '2026-12-04T08:00:00Z', quality: 'delayed' }
const original = useStore.getState()
const saved = () => useStore.getState().watchlist[0]

beforeEach(() => {
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
})
afterEach(() => {
  useStore.setState(original)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function openEditor(entry: WatchlistEntry, watchlist: WatchlistEntry[], verify: (tools: {
  click: (label: string) => Promise<void>
  type: (label: string, value: string) => Promise<void>
  submit: () => Promise<void>
  error: () => string | null | undefined
}) => Promise<void>) {
  useStore.setState({ watchlist })
  const container = document.createElement('div')
  const root = createRoot(container)
  function Editor() {
    const current = useStore(state => state.watchlist.find(item => item.symbol === entry.symbol && item.type === entry.type))
    return <PurchaseEditor entry={current ?? entry} quote={quote} fxRates={{ PLN: 1 }} onClose={() => undefined} />
  }
  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}><Editor /></SWRConfig>))
    await verify({
      click: label => act(async () => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click()),
      type: (label, value) => act(async () => {
        const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }),
      submit: () => act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }),
      error: () => container.querySelector('[role="alert"]')?.textContent,
    })
  } finally {
    await act(async () => root.unmount())
  }
}

const apple = (...purchases: Purchase[]): WatchlistEntry => ({ symbol: 'AAPL', name: 'Apple', type: 'stock', purchases })

it('changes the edited purchase after an update moved the rows, and keeps its rates and currency', async () => {
  await openEditor(apple(second), [apple(first, second)], async ({ click, type, submit }) => {
    await click('Edytuj zakup 1')
    await act(async () => useStore.setState({ watchlist: [apple({ date: '2025-12-01', quantity: 9, price: 9 }, { ...first, ratesToPln: { ...first.ratesToPln } }, second)] }))
    await type('Ilość', '5')
    await submit()
    expect(saved().purchases).toEqual([{ date: '2025-12-01', quantity: 9, price: 9 }, { ...first, quantity: 5 }, second])
    expect(saved().currency).toBe('USD')
  })
})

it('stores nothing when the edited purchase is gone', async () => {
  await openEditor(apple(first), [apple(first, second)], async ({ click, submit, error }) => {
    await click('Edytuj zakup 1')
    await act(async () => useStore.setState({ watchlist: [apple(second)] }))
    await submit()
    expect(error()).toContain('Tej transakcji już nie ma')
    expect(saved()).toEqual(apple(second))
  })
})

it('asks before it deletes a transaction', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  await openEditor(apple(first), [apple(first, second)], async ({ click }) => {
    await click('Usuń zakup 1')
    expect(saved().purchases).toEqual([first, second])
    await click('Usuń zakup 1')
    expect(saved().purchases).toEqual([second])
    expect(confirm).toHaveBeenCalledTimes(2)
  })
})

it('refuses a purchase when the symbol belongs to an asset of another type', async () => {
  const bitcoin: WatchlistEntry = { symbol: 'BTC', name: 'Bitcoin', type: 'crypto' }
  await openEditor({ symbol: 'BTC', name: 'Grayscale', type: 'stock' }, [bitcoin], async ({ type, submit, error }) => {
    await type('Ilość', '1')
    await type('Kurs zakupu do PLN', '4')
    await submit()
    expect(error()).toContain('Bitcoin')
    expect(useStore.getState().watchlist).toEqual([bitcoin])
  })
})
