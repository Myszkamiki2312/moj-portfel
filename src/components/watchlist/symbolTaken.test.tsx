import React, { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CandlestickChart from '@/components/chart/CandlestickChart'
import { useStore } from '@/lib/store/useStore'
import type { WatchlistEntry } from '@/types'
import Watchlist from './Watchlist'

vi.mock('lightweight-charts', () => ({
  ColorType: {}, CrosshairMode: {},
  createChart: () => {
    const series = new Proxy({}, { get: () => () => series })
    return new Proxy({}, { get: () => () => series })
  },
}))

const bitcoin: WatchlistEntry = { symbol: 'BTC', name: 'Bitcoin', type: 'crypto' }
const original = useStore.getState()

beforeEach(() => {
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.startsWith('/api/search')
    ? [{ symbol: 'BTC', name: 'Grayscale Bitcoin Mini Trust', type: 'stock', exchange: 'NYSE' }] : [])))
  useStore.setState({ watchlist: [bitcoin], alerts: [], cloud: null, selectedSymbol: 'BTC', selectedType: 'stock' })
})
afterEach(() => {
  useStore.setState(original)
  vi.unstubAllGlobals()
})

async function render(page: ReactNode, verify: (container: HTMLElement, click: (text: string) => Promise<void>) => Promise<void>) {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map() }}>{page}</SWRConfig>))
    await verify(container, text => act(async () => [...container.querySelectorAll('button')].find(button => button.textContent?.includes(text))!.click()))
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
}

it.each(['+ Obserwuj', '+ Dodaj zakup'])('says on the chart why "%s" cannot save an ETF with the symbol of a coin', async button => {
  await render(<CandlestickChart />, async (container, click) => {
    await click(button)
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Bitcoin (krypto)')
    expect(container.querySelector('form')).toBeNull()
    expect(useStore.getState().watchlist).toEqual([bitcoin])
  })
})

it('says in the watchlist search which entry is in the way', async () => {
  await render(<Watchlist />, async (container, click) => {
    await click('+ Dodaj symbol')
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Nazwa lub symbol"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'grayscale')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const option = () => [...container.querySelectorAll<HTMLElement>('[role="option"]')].find(item => item.textContent?.includes('Grayscale'))
    await vi.waitFor(async () => { await act(async () => undefined); expect(option()).toBeDefined() })
    await act(async () => option()!.click())
    expect([...container.querySelectorAll('[role="alert"]')].map(alert => alert.textContent).join()).toContain('Bitcoin (krypto)')
    expect(useStore.getState().watchlist).toEqual([bitcoin])
  })
})
