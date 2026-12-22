import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchDetails, fetchEarnings, fetchMovers } from './tradingviewMarket'

const fetchMock = vi.fn()
beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => { vi.unstubAllGlobals(); fetchMock.mockReset() })

const requestBody = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body)
const answer = (values: Record<string, unknown>, ticker: string) => async (_url: string, init: RequestInit) => {
  const { columns } = JSON.parse(init.body as string)
  return Response.json({ data: [{ s: ticker, d: columns.map((column: string) => values[column] ?? null) }] })
}

describe('fetchDetails', () => {
  it('asks for company currency and orders financial periods from oldest', async () => {
    fetchMock.mockImplementation(answer({
      fundamental_currency_code: 'PLN', close: 124.5, change_abs: 0.72, market_cap_basic: 143e9,
      fiscal_period_fy_h: [2025, 2024], total_revenue_fy_h: [267, 294], net_income_fy_h: [2, -3],
      fiscal_period_end_fq: Date.UTC(2026, 7, 31) / 1000, total_revenue_fq_h: [80, 76, null], net_income_fq_h: [5, 7, 8],
    }, 'GPW:PKN'))
    const details = await fetchDetails('PKN.WA', 'stock')

    expect(requestBody(0).price_conversion).toEqual({ to_symbol: false })
    expect(details).toMatchObject({ currency: 'PLN', marketCap: 143e9 })
    expect(details?.previousClose).toBeCloseTo(123.78)
    expect(details?.annual).toEqual([{ label: '2024', revenue: 294, netIncome: -3 }, { label: '2025', revenue: 267, netIncome: 2 }])
    // Counting back from 31 August must land in May.
    expect(details?.quarterly.map(period => period.label)).toEqual(['maj 2026', 'sie 2026'])
  })

  it('returns null for an unknown symbol', async () => {
    fetchMock.mockResolvedValue(Response.json({ data: [] }))
    expect(await fetchDetails('NOPE', 'stock')).toBeNull()
  })
})

describe('market lists', () => {
  it('maps exchange tickers to app symbols and keeps only real gains', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => Response.json({
      data: JSON.parse(init.body as string).sort.sortOrder === 'desc'
        ? [{ s: 'GPW:PKN', d: ['Orlen', 124.5, 0.5, 'PLN', 'GPW'] }, { s: 'GPW:CDR', d: ['CD Projekt', 300, -1, 'PLN', 'GPW'] }]
        : [{ s: 'GPW:CDR', d: ['CD Projekt', 300, -1, 'PLN', 'GPW'] }],
    }))
    const movers = await fetchMovers('pl')
    expect(movers.gainers.map(item => item.symbol)).toEqual(['PKN.WA'])
    expect(movers.losers.map(item => item.symbol)).toEqual(['CDR.WA'])
    expect(movers.active).toHaveLength(2)
  })

  it('converts American share classes in the earnings list', async () => {
    fetchMock.mockResolvedValue(Response.json({ data: [{ s: 'NYSE:BRK.B', d: ['Berkshire', 1_799_928_000, 'NYSE'] }] }))
    expect(await fetchEarnings('us')).toEqual([{ symbol: 'BRK-B', name: 'Berkshire', type: 'stock', date: '2027-01-14T12:00:00.000Z', exchange: 'NYSE' }])
  })
})
