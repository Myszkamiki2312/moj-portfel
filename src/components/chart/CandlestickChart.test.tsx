import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OHLCBar } from '@/types'
import CandlestickChart from './CandlestickChart'

const { areaData, volumeData, markers, lineData, state } = vi.hoisted(() => ({
  areaData: vi.fn(), volumeData: vi.fn(), markers: vi.fn(), lineData: vi.fn(),
  // One object, like the real store: a new watchlist per render would re-run the chart effects.
  state: { selectedSymbol: 'BTC', selectedType: 'crypto', watchlist: [], baseCurrency: 'PLN' },
}))

vi.mock('@/lib/store/useStore', () => ({ useStore: (select = (value: unknown) => value) => select(state) }))

vi.mock('lightweight-charts', () => ({
  ColorType: { Solid: 'solid' },
  CrosshairMode: { Normal: 0 },
  createChart: () => ({
    addAreaSeries: () => ({ setData: areaData, applyOptions: vi.fn(), setMarkers: markers, createPriceLine: vi.fn(), removePriceLine: vi.fn() }),
    addHistogramSeries: () => ({ setData: volumeData, priceScale: () => ({ applyOptions: vi.fn() }) }),
    addLineSeries: () => ({ setData: lineData }),
    removeSeries: vi.fn(),
    applyOptions: vi.fn(),
    subscribeCrosshairMove: vi.fn(),
    timeScale: () => ({ fitContent: vi.fn() }),
    remove: vi.fn(),
  }),
}))

class ResizeObserverStub {
  observe() {}
  disconnect() {}
}

const candle: OHLCBar = { time: '2026-12-03', open: 100, close: 110, high: 120, low: 90, quality: 'live' }

describe('CandlestickChart', () => {
  const container = document.createElement('div')
  let root: ReturnType<typeof createRoot>

  async function renderChart(bars: OHLCBar[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('range=1M')) return new Response(null, { status: 503 })
      return Response.json(url.startsWith('/api/chart') ? bars : [])
    }))
    await act(async () => {
      root.render(
        <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
          <CandlestickChart />
        </SWRConfig>
      )
    })
    await vi.waitFor(() => expect(areaData).toHaveBeenLastCalledWith(bars.map(bar => ({ time: bar.time, value: bar.close }))))
  }

  beforeEach(() => {
    vi.clearAllMocks()
    state.selectedType = 'crypto'
    vi.stubGlobal('React', React)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  })

  it('shows HTTP 503 after switching ranges and clears the old plots', async () => {
    await renderChart([{ ...candle, volume: 5 }])
    const month = [...container.querySelectorAll('button')].find(button => button.textContent === '1M')
    expect(month).toBeDefined()
    await act(async () => month?.click())

    expect(container.textContent).toContain('Błąd pobierania wykresu')
    expect(container.textContent).not.toContain('Ładowanie wykresu')
    expect(areaData).toHaveBeenLastCalledWith([])
    expect(volumeData).toHaveBeenLastCalledWith([])

    const week = [...container.querySelectorAll('button')].find(button => button.textContent === '1D')
    await act(async () => week?.click())
    expect(container.textContent).not.toContain('Błąd pobierania wykresu')
    expect(areaData).toHaveBeenLastCalledWith([{ time: candle.time, value: candle.close }])
  })

  it('omits missing volume while preserving a real zero', async () => {
    const zero = { ...candle, time: '2026-12-04', volume: 0 }
    await renderChart([candle, zero])

    expect(volumeData).toHaveBeenLastCalledWith([expect.objectContaining({ time: zero.time, value: 0 })])
  })

  it('marks news that arrived before the chart was created', async () => {
    const fallback = {
      '/api/chart?symbol=BTC&type=crypto&range=1D': [candle],
      '/api/news': [{ id: '1', title: 'BTC rises', source: 'Test', url: '#', publishedAt: `${candle.time}T12:00:00Z` }],
    }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(fallback[url as keyof typeof fallback] ?? [])))
    await act(async () => {
      root.render(<SWRConfig value={{ provider: () => new Map(), fallback, revalidateOnMount: false }}><CandlestickChart /></SWRConfig>)
    })

    await vi.waitFor(() => expect(markers).toHaveBeenLastCalledWith([expect.objectContaining({ time: candle.time })]))
  })

  it('compares another asset by its change over the range', async () => {
    const next = { ...candle, time: '2026-12-04', close: 121 }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
      url.startsWith('/api/chart?symbol=DAX') ? [{ ...candle, close: 200 }, { ...next, close: 180 }]
        : url.startsWith('/api/chart') ? [candle, next]
          : url.startsWith('/api/search') ? [{ symbol: 'DAX', name: 'Dax fund', type: 'stock' }] : []
    )))
    await act(async () => {
      root.render(<SWRConfig value={{ provider: () => new Map() }}><CandlestickChart /></SWRConfig>)
    })
    await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '+ Porównaj')?.click())
    const input = container.querySelector<HTMLInputElement>('[role="combobox"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'dax f')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await vi.waitFor(() => expect(container.querySelector('[role="option"]')?.textContent).toContain('Dax fund'))
    await act(async () => container.querySelector<HTMLElement>('[role="option"]')?.click())

    await vi.waitFor(() => expect(lineData).toHaveBeenLastCalledWith([{ time: candle.time, value: 200 }, { time: next.time, value: 180 }]))
    const legend = container.querySelector('[aria-label="Porównywane aktywa"]')
    expect(legend?.textContent).toContain('+10,00%')
    expect(legend?.textContent).toContain('−10,00%')
  })

  it('ends at the shared quote and names its currency', async () => {
    const today = new Date().toISOString().slice(0, 10)
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
      url.startsWith('/api/chart') ? [{ ...candle, source: 'CoinGecko' }, { ...candle, time: today, source: 'CoinGecko' }]
        : url.startsWith('/api/prices') ? [{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto', price: 115, currency: 'USD', quality: 'delayed', source: 'TradingView Scanner — test', lastUpdated: new Date().toISOString() }]
          : url === '/api/indices' ? [{ symbol: 'USDPLN', name: 'USD/PLN', value: 4, change: 0, pct: 0, quality: 'delayed' }]
            : []
    )))
    await act(async () => {
      root.render(<SWRConfig value={{ provider: () => new Map() }}><CandlestickChart /></SWRConfig>)
    })

    await vi.waitFor(() => expect(areaData).toHaveBeenLastCalledWith([{ time: candle.time, value: 110 }, { time: today, value: 115 }]))
    expect(container.textContent).toContain('115,00USD')
    expect(container.textContent).toContain('≈ 460,00 PLN')
    expect(container.textContent).toContain('Opóźnione')
    expect(container.textContent).toContain('CoinGecko + TradingView Scanner')
  })

  const quote = () => ({ symbol: 'BTC', name: 'Bitcoin', type: state.selectedType, price: 115, changePercent24h: 2, currency: 'USD', quality: 'delayed', lastUpdated: '2026-12-10T12:00:00Z' })
  async function renderWithQuote(bars: OHLCBar[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(
      url.startsWith('/api/chart') ? bars : url.startsWith('/api/prices') ? [quote()] : []
    )))
    await act(async () => {
      root.render(<SWRConfig value={{ provider: () => new Map() }}><CandlestickChart /></SWRConfig>)
    })
  }

  it('shows the price of the quote on every range, with the change of that range', async () => {
    // Shares: after a closed session the last bar stays as it is.
    state.selectedType = 'stock'
    await renderWithQuote([candle, { ...candle, time: '2026-12-04', close: 121 }])
    await vi.waitFor(() => expect(container.textContent).toContain('115,00USD'))
    expect(container.textContent).toContain('+2,00%')
    await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '1M')?.click())
    await vi.waitFor(() => expect(container.textContent).toContain('+10,00%'))
    expect(container.textContent).toContain('115,00USD')
    expect(container.textContent).toContain('Opóźnione')
  })

  it('labels the price also when the range has no history', async () => {
    await renderWithQuote([])
    await vi.waitFor(() => expect(container.textContent).toContain('Brak historii dla tego zakresu'))
    expect(container.textContent).toContain('115,00USD')
    expect(container.textContent).toContain('Opóźnione')
    expect(container.textContent).not.toContain('Brak danych')
  })

  it('never puts a real price above demo history', async () => {
    await renderWithQuote([{ ...candle, quality: 'demo' }, { ...candle, time: '2026-12-04', close: 121, quality: 'demo' }])
    await vi.waitFor(() => expect(container.textContent).toContain('121,00'))
    expect(container.textContent).toContain('Dane demo')
    expect(container.textContent).not.toContain('115,00')
    expect(container.textContent).not.toContain('dzisiaj')
  })
})
