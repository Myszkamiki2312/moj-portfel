import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig, useSWRConfig } from 'swr'
import { expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import { localDay } from '@/lib/utils/formatters'
import type { AssetPrice, MarketIndex, WatchlistEntry } from '@/types'
import Watchlist from './Watchlist'

const baseQuote = { name: 'Test quote', type: 'stock' as const, change24h: 0, changePercent24h: 0, turnover24h: 0, marketCap: 0, lastUpdated: '2026-12-04T08:00:00Z' }
const gbpRate: MarketIndex = { symbol: 'GBPPLN', name: 'GBP/PLN', value: 5, change: 0, pct: 0, quality: 'delayed' }

async function observeWatchlist(watchlist: WatchlistEntry[], quotes: AssetPrice[], verify: (container: HTMLDivElement, setFx: (rates: MarketIndex[]) => Promise<unknown>) => void | Promise<void>) {
  const original = useStore.getState()
  useStore.setState({ watchlist, selectedSymbol: watchlist[0].symbol, selectedType: watchlist[0].type, baseCurrency: 'PLN', alerts: [] })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.startsWith('/api/prices') ? quotes : [])))
  const container = document.createElement('div')
  // A browser submits only forms that are in the document.
  document.body.append(container)
  const root = createRoot(container)
  let setFx: (rates: MarketIndex[]) => Promise<unknown> = async () => undefined

  function WatchlistWithTestCache() {
    const { mutate } = useSWRConfig()
    setFx = rates => mutate('/api/indices', rates, { revalidate: false })
    return <Watchlist />
  }

  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map() }}><WatchlistWithTestCache /></SWRConfig>))
    await verify(container, setFx)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    useStore.setState(original)
    vi.unstubAllGlobals()
  }
}

it.each([
  { price: 300, quality: 'demo' as const },
  { price: 0, quality: 'live' as const },
  { price: NaN, quality: 'live' as const },
])('withholds the whole portfolio when one position has $quality price $price', async quote => {
  const watchlist: WatchlistEntry[] = [
    { symbol: 'AAPL', name: 'Apple', type: 'stock', quantity: 1, avgPrice: 100 },
    { symbol: 'CDR.WA', name: 'CD Projekt', type: 'stock', quantity: 1, avgPrice: 200 },
  ]
  await observeWatchlist(watchlist, [
    { ...baseQuote, symbol: 'AAPL', currency: 'PLN', ...quote },
    { ...baseQuote, symbol: 'CDR.WA', currency: 'PLN', price: 250, quality: 'live' },
  ], async container => {
    expect(container.textContent).toContain('Brak pełnej wyceny portfela')
    expect(container.textContent).not.toContain('Zysk z posiadanych')
    const edit = container.querySelector<HTMLButtonElement>('[aria-label="Transakcje AAPL"]')
    expect(edit).toBeTruthy()
    await act(async () => edit?.click())
    expect(container.textContent).toContain('Transakcje — Apple')
  })
})

it('saves a GBX position with a manual historical rate and values it once the GBP/PLN quote arrives', async () => {
  await observeWatchlist([{ symbol: 'VOD.L', name: 'Vodafone', type: 'stock', quantity: 1, avgPrice: 50 }], [{
    ...baseQuote, symbol: 'VOD.L', currency: 'GBX', price: 120, quality: 'delayed',
  }], async (container, setFx) => {
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Transakcje VOD.L"]')?.click())
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Edytuj zakup 1"]')?.click())
    const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    expect(setInput).toBeTruthy()
    await act(async () => {
      for (const [label, value] of [['Data zakupu', localDay()], ['Ilość', '2'], ['Cena za sztukę (GBX)', '100'], ['Kurs zakupu do PLN', '0.04']]) {
        const input = container.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)
        expect(input).toBeTruthy()
        setInput?.call(input, value)
        input?.dispatchEvent(new Event('input', { bubbles: true }))
      }
    })
    const save = [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === 'Zapisz zmiany')
    await act(async () => save?.click())
    expect(useStore.getState().watchlist[0]).toMatchObject({ quantity: 2, avgPrice: 100, purchaseFxRateToPln: 0.04 })
    expect(useStore.getState().watchlist[0].purchases).toEqual([expect.objectContaining({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), quantity: 2, price: 100, fxToPln: 0.04 })])
    expect(container.textContent).toContain('Brakuje kursu FX')

    await act(async () => { await setFx([gbpRate]) })
    expect(container.textContent).toContain('GBP/PLN 5,0000')
    expect(container.textContent).toContain('+50,00%')
  })
})

it('keeps showing the other rows while a new symbol loads', async () => {
  const aapl = { symbol: 'AAPL', name: 'Apple', type: 'stock' as const }
  await observeWatchlist([aapl], [{ ...baseQuote, symbol: 'AAPL', price: 123, currency: 'PLN' }], async container => {
    expect(container.textContent).toContain('123,00')
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    await act(async () => useStore.getState().addToWatchlist({ symbol: 'PKN', name: 'PKN', type: 'stock' }))

    expect(container.textContent).toContain('123,00')
    expect(container.textContent).toContain('PKN')
  })
})
