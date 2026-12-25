import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchYahooCloses, fetchYahooQuote, fetchYahooOHLC, withYahooPrice } from './yahoo'

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: async () => body } as Response
}

function chartResult(overrides: Record<string, unknown> = {}) {
  return {
    chart: {
      result: [
        {
          meta: {
            regularMarketPrice: 100,
            chartPreviousClose: 90,
            regularMarketVolume: 1000,
            currency: 'usd',
            longName: 'Test Co',
            ...((overrides.meta as object) ?? {}),
          },
          timestamp: [1700000000, 1700086400],
          indicators: { quote: [{ open: [95, 98], high: [101, 102], low: [90, 96], close: [98, 100], volume: [500, 600] }] },
          ...overrides,
        },
      ],
    },
  }
}

describe('fetchYahooQuote', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns a quote built from the base-symbol response', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse(chartResult({ meta: { regularMarketPrice: 100, chartPreviousClose: 90, currency: 'pln' } })))
    const quote = await fetchYahooQuote('PKN.WA')
    expect(quote?.price).toBe(100)
    expect(quote?.change24h).toBe(2) // Previous session close was 98, before the quote at 100.
    expect(quote?.currency).toBe('PLN')
    expect(quote?.source).toBe('Yahoo Finance')
  })

  it('skips a quote when the response cannot confirm the currency', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(chartResult({ meta: { regularMarketPrice: 100 } })))
    await expect(fetchYahooQuote('PKN.WA')).resolves.toBeNull()
  })

  it('returns null when the base symbol already has a dot suffix and fails', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({ chart: { result: [null] } }))
    const quote = await fetchYahooQuote('BADTICKER.WA')
    expect(quote).toBeNull()
  })

  it('falls back to trying exchange suffixes for a plain symbol', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
      if (url.includes('SYM?') || url.includes('/SYM?')) return jsonResponse({ chart: { result: [null] } })
      if (url.includes('SYM.WA')) return jsonResponse(chartResult())
      return jsonResponse({ chart: { result: [null] } })
    })
    const quote = await fetchYahooQuote('SYM')
    expect(quote?.price).toBe(100)
  })

  it('chooses the exchange by the order of the list, not by the fastest answer', async () => {
    const named = (longName: string) => jsonResponse(chartResult({ meta: { regularMarketPrice: 100, currency: 'EUR', longName } }))
    vi.mocked(fetch).mockImplementation(async url => {
      if (String(url).includes('/SYM.DE?')) return named('German')
      if (!String(url).includes('/SYM.WA?')) return { ...jsonResponse({}, false), status: 404 } as Response
      await new Promise(resolve => setTimeout(resolve, 10))
      return named('Polish')
    })
    expect((await fetchYahooQuote('SYM'))?.name).toBe('Polish')
  })

  it.each(['/SYM?', '/SYM.WA?'])('does not take another company while %s is failing', async failing => {
    vi.mocked(fetch).mockImplementation(async url => {
      if (String(url).includes('/SYM.DE?')) return jsonResponse(chartResult({ meta: { regularMarketPrice: 100, currency: 'EUR' } }))
      return { ...jsonResponse({}, false), status: String(url).includes(failing) ? 429 : 404 } as Response
    })
    expect(await fetchYahooQuote('SYM')).toBeNull()
    await expect(fetchYahooCloses('SYM', 2026)).rejects.toThrow('Yahoo 429')
  })

  it('returns null when every suffix attempt fails', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({ chart: { result: [null] } }))
    const quote = await fetchYahooQuote('NOPE')
    expect(quote).toBeNull()
  })

  it('returns null when fetch rejects with a network error', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('network down'))
    const quote = await fetchYahooQuote('PKN.WA')
    expect(quote).toBeNull()
  })

  it('returns null on a non-ok HTTP response', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({}, false))
    const quote = await fetchYahooQuote('PKN.WA')
    expect(quote).toBeNull()
  })

  it('computes changePercent24h as 0 when previous close is not positive', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse(chartResult({ meta: { regularMarketPrice: 50, chartPreviousClose: 0, currency: 'PLN' }, timestamp: [] }))
    )
    const quote = await fetchYahooQuote('PKN.WA')
    expect(quote?.changePercent24h).toBe(0)
  })

  it('keeps pence quotes and chart prices in the same unit used by TradingView', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(chartResult({
      meta: { regularMarketPrice: 105.7, currency: 'GBp', chartPreviousClose: 90 },
    })))
    const quote = await fetchYahooQuote('VOD.L')
    const bars = await fetchYahooOHLC('VOD.L', 30)
    expect(quote).toMatchObject({ price: 105.7, currency: 'GBX' })
    expect(quote?.change24h).toBeCloseTo(7.7)
    expect(quote?.changePercent24h).toBeCloseTo((105.7 / 98 - 1) * 100)
    expect(bars[0]).toMatchObject({ open: 95, high: 101, low: 90, close: 98, volume: 500 })
  })
})

describe('fetchYahooOHLC', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('maps timestamps and OHLCV arrays into bars', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse(chartResult()))
    const bars = await fetchYahooOHLC('PKN.WA', 10)
    expect(bars).toHaveLength(2)
    expect(bars[0]).toMatchObject({ open: 95, high: 101, low: 90, close: 98, volume: 500, source: 'Yahoo Finance' })
  })

  it('filters out bars with a non-positive close/open/high/low', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse(
        chartResult({
          timestamp: [1700000000, 1700086400],
          indicators: { quote: [{ open: [95, 0], high: [101, 0], low: [90, 0], close: [98, 0], volume: [500, 0] }] },
        })
      )
    )
    const bars = await fetchYahooOHLC('PKN.WA', 10)
    expect(bars).toHaveLength(1)
  })

  it('skips a bar whose timestamp is not finite', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse(
        chartResult({
          timestamp: [1700000000, NaN],
          indicators: { quote: [{ open: [95, 98], high: [101, 102], low: [90, 96], close: [98, 100], volume: [500, 600] }] },
        })
      )
    )
    const bars = await fetchYahooOHLC('PKN.WA', 10)
    expect(bars).toHaveLength(1)
  })

  it('returns an empty array when ticker resolution fails entirely', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({ chart: { result: [null] } }))
    const bars = await fetchYahooOHLC('NOPE', 10)
    expect(bars).toEqual([])
  })

  it('returns an empty array when fetch throws', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'))
    const bars = await fetchYahooOHLC('PKN.WA', 10)
    expect(bars).toEqual([])
  })

  it('picks a wider Yahoo range for a larger day count', async () => {
    const mockFetch = fetch as ReturnType<typeof vi.fn>
    mockFetch.mockResolvedValue(jsonResponse(chartResult()))
    await fetchYahooOHLC('PKN.WA', 200)
    const calledUrl = mockFetch.mock.calls[0][0] as string
    expect(calledUrl).toContain('range=1y')
  })

  it('trims the monthly minimum to the requested days', async () => {
    const day = (date: string) => Date.parse(`${date}T14:30:00Z`) / 1000
    const flat = [10, 10, 10]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ chart: { result: [{
      meta: { regularMarketPrice: 10 },
      timestamp: [day('2026-11-23'), day('2026-12-15'), day('2026-12-22')],
      indicators: { quote: [{ open: flat, high: flat, low: flat, close: flat, volume: flat }] },
    }] } })))

    expect((await fetchYahooOHLC('AAPL', 7)).map(bar => bar.time)).toEqual(['2026-12-15', '2026-12-22'])
  })
})

describe('withYahooPrice', () => {
  const delayed = { symbol: 'KO', name: 'Coca-Cola', price: 90, change24h: 0, changePercent24h: 0, turnover24h: 7, marketCap: 8, type: 'stock' as const, currency: 'USD', lastUpdated: '', quality: 'delayed' as const }
  const answer = (ageSeconds: number, meta: object = {}) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(chartResult({
    timestamp: [], meta: { regularMarketPrice: 99, chartPreviousClose: 90, currency: 'USD', regularMarketTime: Date.now() / 1000 - ageSeconds, ...meta },
  }))))
  afterEach(() => { vi.unstubAllGlobals() })

  it('calls a price live only when it is recent', async () => {
    answer(3)
    const quote = await withYahooPrice(delayed)
    expect(quote).toMatchObject({ price: 99, change24h: 9, marketCap: 8, quality: 'live' })
    expect(quote.changePercent24h).toBeCloseTo(10)
    answer(3600)
    expect(await withYahooPrice(delayed)).toMatchObject({ price: 99, quality: 'delayed' })
  })

  it('counts the change of a price from another exchange from the home close', async () => {
    const home = { ...delayed, price: 98, change24h: 2 }
    answer(3)
    const quote = await withYahooPrice(home, 'KOd.XD')
    expect(quote).toMatchObject({ symbol: 'KO', price: 99, change24h: 3, quality: 'live', source: 'Cboe Europe (Yahoo Finance)' })
    answer(16 * 60)
    expect(await withYahooPrice(home, 'KOd.XD')).toBe(home)
    answer(3, { regularMarketPrice: 50 })
    expect(await withYahooPrice(home, 'KOd.XD')).toBe(home)
  })

  it('matches London prices, which Yahoo gives in GBp and the quote in GBX', async () => {
    const london = { ...delayed, symbol: 'VOD.L', currency: 'GBX', price: 98, change24h: 2 }
    answer(3, { currency: 'GBp' })
    expect(await withYahooPrice(london, 'VODl.XC')).toMatchObject({ price: 99, currency: 'GBX', quality: 'live' })
    answer(3, { currency: 'GBP' })
    expect(await withYahooPrice(london, 'VODl.XC')).toBe(london)
  })

  it('keeps the quote when Yahoo has an older session, another currency or fails', async () => {
    answer(20 * 3600)
    expect(await withYahooPrice(delayed)).toBe(delayed)
    answer(3, { currency: 'EUR' })
    expect(await withYahooPrice(delayed)).toBe(delayed)
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')))
    expect(await withYahooPrice(delayed)).toBe(delayed)
  })
})

it('attaches dividends to their trading day', async () => {
  const day = Date.parse('2026-06-17T07:00:00Z') / 1000
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(chartResult({
    meta: { regularMarketPrice: 2, exchangeTimezoneName: 'Europe/Warsaw' },
    timestamp: [day - 86_400, day],
    indicators: { quote: [{ open: [1, 2], high: [1, 2], low: [1, 2], close: [1, 2], volume: [1, 1] }] },
    events: { dividends: { [day]: { amount: 8, date: day } } },
  }))))
  expect(await fetchYahooCloses('PKN.WA', 2026)).toEqual([{ time: '2026-06-16', close: 1 }, { time: '2026-06-17', close: 2, dividend: 8 }])
  vi.unstubAllGlobals()
})
