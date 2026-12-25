import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import type { AssetPrice, WatchlistEntry } from '@/types'
import Portfolio from './Portfolio'

const original = useStore.getState()
const container = document.createElement('div')
let root: ReturnType<typeof createRoot>

const quote = (symbol: string, patch: Partial<AssetPrice> = {}): AssetPrice => ({
  symbol, name: symbol, price: 150, change24h: 0, changePercent24h: 0, turnover24h: 0, marketCap: 0,
  type: 'stock', currency: 'PLN', lastUpdated: '', quality: 'delayed', ...patch,
})
const held: WatchlistEntry = { symbol: 'PKN.WA', name: 'Orlen', type: 'stock', purchases: [{ date: '2026-12-01', quantity: 1, price: 100 }], quantity: 1, avgPrice: 100 }
const sold: WatchlistEntry = {
  symbol: 'GONE', name: 'Gone', type: 'stock',
  purchases: [{ date: '2026-12-01', quantity: 1, price: 10 }], sales: [{ date: '2026-12-03', quantity: 1, price: 15 }],
}

beforeEach(() => {
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  useStore.setState(original)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function show(watchlist: WatchlistEntry[], quotes: AssetPrice[], closes: (url: string) => Response = () => Response.json([])) {
  useStore.setState({ watchlist, baseCurrency: 'PLN' })
  const fetchMock = vi.fn(async (url: string) => url.startsWith('/api/closes') ? closes(url) : Response.json([]))
  vi.stubGlobal('fetch', fetchMock)
  const bySymbol = Object.fromEntries(quotes.map(item => [item.symbol, item]))
  await act(async () => root.render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Portfolio list={null} entries={watchlist} quotes={bySymbol} fxRates={{ PLN: 1, USD: 4 }} indices={[]} loading={false} />
    </SWRConfig>
  ))
  return fetchMock
}

it('counts a sold company without a quote in the currency saved with its transactions', async () => {
  await show([held, { ...sold, currency: 'USD' }], [quote('PKN.WA')])
  expect(container.textContent).toContain('Zysk ze sprzedaży+20,00')
  expect(container.textContent).toContain('⚠ Zakupy i sprzedaże bez kursu waluty')
  expect(container.textContent).not.toContain('pomijają')
})

it('leaves out a sold company of an unknown currency and says so', async () => {
  await show([held, sold], [quote('PKN.WA')])
  expect(container.textContent).toContain('Zysk z posiadanych')
  expect(container.textContent).toContain('pomijają sprzedane pozycje, których waluty nie znamy: GONE.')
  expect(container.textContent).not.toContain('Zysk ze sprzedaży')
})

it('still waits for the price of a held position', async () => {
  await show([{ ...held, currency: 'PLN' }, { ...sold, currency: 'USD' }], [])
  expect(container.textContent).toContain('Brak pełnej wyceny portfela')
})

it('shows a share below one percent as such', async () => {
  await show([held, { ...held, symbol: 'CDR.WA', quantity: 1 }], [quote('PKN.WA', { price: 1000 }), quote('CDR.WA', { price: 2 })])
  expect(container.textContent).toContain('CDR.WA · <1%')
  expect(container.textContent).toContain('PKN.WA · 100%')
})

it('keeps the dividends of the others when one history fails, names it and tries again', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  let broken = true
  const fetchMock = await show([held, { ...held, symbol: 'CDR.WA' }], [quote('PKN.WA'), quote('CDR.WA')], url => {
    if (url.includes('CDR.WA')) return broken ? new Response(null, { status: 503 }) : Response.json([{ time: '2026-12-01', close: 100 }])
    return Response.json(url.includes('PKN.WA') ? [{ time: '2026-12-01', close: 100 }, { time: '2026-12-02', close: 100, dividend: 3 }] : [])
  })
  await vi.waitFor(() => expect(container.textContent).toContain('Dywidendy brutto+3,00'))
  expect(container.textContent).toContain('Nie udało się pobrać dywidend: CDR.WA.')
  expect(container.textContent).toContain('Nie udało się pobrać historii cen: CDR.WA.')

  broken = false
  const before = fetchMock.mock.calls.length
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  await vi.waitFor(() => expect(container.textContent).not.toContain('CDR.WA. Ponawiam'))
  expect(fetchMock.mock.calls.length).toBeGreaterThan(before)
  expect(container.textContent).not.toContain('Nie udało się pobrać')
})

it('explains why an asset whose symbol is taken by another type cannot be added', async () => {
  await show([{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' }], [])
  vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ symbol: 'BTC', name: 'Grayscale ETF', type: 'stock' }])))
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '+ Dodaj zakup')?.click())
  const input = container.querySelector<HTMLInputElement>('[role="combobox"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'grayscale')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await vi.waitFor(() => expect(container.querySelector('[role="option"]')?.textContent).toContain('Grayscale'))
  await act(async () => container.querySelector<HTMLElement>('[role="option"]')?.click())
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Bitcoin (krypto)')
  expect(container.textContent).not.toContain('Transakcje —')
})
