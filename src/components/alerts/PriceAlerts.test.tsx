import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig, useSWRConfig } from 'swr'
import { expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import Watchlist from '@/components/watchlist/Watchlist'
import Ticker from '@/components/ui/Ticker'
import type { AssetPrice } from '@/types'
import { watchlistPricesKey } from '@/lib/utils/watchlistPrices'
import PriceAlerts from './PriceAlerts'

it('shows the trigger currency and ignores demo quotes while monitoring real prices', async () => {
  const original = useStore.getState()
  const watchlist = [{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' as const }, { symbol: 'ETH', name: 'Ethereum', type: 'crypto' as const }]
  const quote = { currency: 'USD', type: 'crypto', change24h: 0, changePercent24h: 0, turnover24h: 0, marketCap: 0 }
  useStore.setState({ watchlist, selectedSymbol: 'ETH', selectedType: 'crypto', baseCurrency: 'PLN', alerts: [] })
  original.addAlert({ symbol: 'BTC', targetPrice: 75_000, direction: 'above', active: true, currency: 'USD' })
  original.addAlert({ symbol: 'ETH', targetPrice: 1_000, direction: 'above', active: true, currency: 'USD' })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.startsWith('/api/prices') ? [
    { ...quote, symbol: 'BTC', name: 'Bitcoin', price: 79_300, quality: 'demo' },
    { ...quote, symbol: 'ETH', name: 'Ethereum', price: 1_500, quality: 'delayed' },
  ] : [])))
  const container = document.createElement('div')
  const root = createRoot(container)

  try {
    await act(async () => root.render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <PriceAlerts />
        <Watchlist />
      </SWRConfig>
    ))
    expect(useStore.getState().alerts).toMatchObject([
      { symbol: 'BTC', active: true, triggered: false },
      { symbol: 'ETH', active: false, triggered: true },
    ])
    const add = [...container.querySelectorAll('button')].find(button => button.textContent?.trim() === '+ Alert')
    await act(async () => add?.click())
    expect(container.querySelector('input[aria-label="Cena w USD"]')).toBeTruthy()
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.unstubAllGlobals()
  }
})

it('shows partial batches, keeps the full cache intact and triggers alerts only from refreshed quotes', async () => {
  const original = useStore.getState()
  const watchlist = Array.from({ length: 101 }, (_, index) => ({ symbol: `STOCK${index + 1}`, name: `Stock ${index + 1}`, type: 'stock' as const }))
  const key = watchlistPricesKey(watchlist)!
  const quote = { currency: 'USD', type: 'stock', change24h: 0, changePercent24h: 0, turnover24h: 0, marketCap: 0 }
  const initialTime = '2026-12-04T08:00:00Z'
  let completed = false
  let refreshAfterCache = false
  let refresh = async (): Promise<unknown> => undefined
  let readCache = (): AssetPrice[] | undefined => undefined
  useStore.setState({ watchlist, selectedSymbol: 'STOCK101', selectedType: 'stock', baseCurrency: 'PLN', alerts: [] })
  original.addAlert({ symbol: 'STOCK101', targetPrice: 300, direction: 'above', active: true, currency: 'USD' })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (!url.startsWith('/api/prices')) return Response.json([])
    const symbols = new URL(url, 'https://dashboard.example').searchParams.get('symbols')!.split(',')
    if (!completed && symbols[0] === 'STOCK51:stock') return new Response(null, { status: 503 })
    return Response.json(symbols.map(item => {
      const symbol = item.split(':')[0]
      const price = symbol === 'STOCK101' ? 330 : symbol === 'STOCK51' ? 33 : refreshAfterCache ? 25 : 10
      return { ...quote, symbol, name: symbol, price, lastUpdated: refreshAfterCache ? '2026-12-04T08:01:00Z' : initialTime }
    }))
  }))

  function Panels() {
    const { cache, mutate } = useSWRConfig()
    refresh = () => mutate(key)
    readCache = () => cache.get(key)?.data
    return <><div id="ticker"><Ticker /></div><PriceAlerts /><Watchlist /></>
  }

  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}><Panels /></SWRConfig>))
    const ticker = container.querySelector('#ticker')!
    const hasSymbol = (symbol: string) => [...ticker.querySelectorAll('span')].some(item => item.textContent === symbol)
    expect(ticker.textContent).toContain('Niepełne odświeżenie cen')
    expect(hasSymbol('STOCK101')).toBe(true)
    expect(hasSymbol('STOCK51')).toBe(false)
    expect(container.textContent?.match(/Niepełne odświeżenie cen/g)).toHaveLength(3)
    expect(readCache()).toBeUndefined()
    expect(useStore.getState().alerts[0]).toMatchObject({ symbol: 'STOCK101', triggered: true })

    completed = true
    await act(async () => { await refresh() })
    expect(readCache()).toHaveLength(101)
    expect(hasSymbol('STOCK51')).toBe(true)
    expect(ticker.textContent).not.toContain('Niepełne odświeżenie cen')

    completed = false
    refreshAfterCache = true
    await act(async () => { await refresh() })
    expect(ticker.textContent).toContain('Niepełne odświeżenie cen')
    expect(hasSymbol('STOCK51')).toBe(true)
    expect(ticker.textContent).toContain('25,0000')
    expect(readCache()?.find(item => item.symbol === 'STOCK51')).toMatchObject({ price: 33, lastUpdated: initialTime })
    expect(readCache()?.[0]).toMatchObject({ price: 10, lastUpdated: initialTime })
    await act(async () => {
      original.addAlert({ symbol: 'STOCK51', targetPrice: 20, direction: 'above', active: true, currency: 'USD' })
      original.addAlert({ symbol: 'STOCK1', targetPrice: 20, direction: 'above', active: true, currency: 'USD' })
    })
    expect(useStore.getState().alerts).toMatchObject([
      { symbol: 'STOCK101', triggered: true },
      { symbol: 'STOCK51', triggered: false },
      { symbol: 'STOCK1', triggered: true },
    ])
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.unstubAllGlobals()
  }
})

it('replaces the ticker loading status with an error when no batch is available', async () => {
  const original = useStore.getState()
  useStore.setState({ watchlist: [{ symbol: 'CDR.WA', name: 'CD Projekt', type: 'stock' }] })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}><Ticker /></SWRConfig>))
    expect(container.textContent).toContain('Błąd odświeżania cen')
    expect(container.textContent).not.toContain('Wczytywanie danych rynkowych')
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.unstubAllGlobals()
  }
})
