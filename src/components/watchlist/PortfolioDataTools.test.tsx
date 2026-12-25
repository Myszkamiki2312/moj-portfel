import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import type { WatchlistEntry } from '@/types'
import PortfolioDataTools from './PortfolioDataTools'

const entry = (symbol: string): WatchlistEntry => ({ symbol, name: symbol, type: 'stock' })

it('asks before a copy replaces purchases, and explains a damaged file in Polish', async () => {
  const original = useStore.getState()
  const owned = [{ ...entry('AAPL'), purchases: [{ quantity: 1, price: 1 }] }]
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  useStore.setState({ watchlist: owned, alerts: [], cloud: null })
  const container = document.createElement('div')
  const root = createRoot(container)
  const load = async (content: string) => {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [{ text: async () => content }] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
  }
  const copy = (count: number) => JSON.stringify({ version: 1, watchlist: Array.from({ length: count }, (_, i) => entry(`S${i}`)) })
  try {
    await act(async () => root.render(<PortfolioDataTools currencies={{}} />))
    await load('{"watchlist": [')
    expect(container.textContent).toContain('Nie udało się odczytać pliku. Jest uszkodzony')
    expect(confirm).not.toHaveBeenCalled()

    await load(copy(2))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('2 symbole'))
    expect(useStore.getState().watchlist).toEqual(owned)

    confirm.mockReturnValue(true)
    await load(copy(5))
    expect(container.textContent).toContain('Zaimportowano 5 symboli')
    // Nothing of value is left to lose now.
    await load(copy(1))
    expect(container.textContent).toContain('Zaimportowano 1 symbol')
    expect(confirm).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})
