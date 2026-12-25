import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchCryptoCloses, fetchCryptoPrices, fetchCryptoOHLC, getCoinId } from './coingecko'

function jsonResponse(body: unknown, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response
}

describe('getCoinId', () => {
  it('resolves a known symbol case-insensitively', () => {
    expect(getCoinId('btc')).toBe('bitcoin')
    expect(getCoinId('BTC')).toBe('bitcoin')
  })

  it('returns undefined for an unknown symbol', () => {
    expect(getCoinId('NOT_A_COIN')).toBeUndefined()
  })
})

describe('fetchCryptoPrices', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns an empty array immediately when no symbols resolve to a known coin id', async () => {
    const result = await fetchCryptoPrices(['NOT_A_COIN'])
    expect(result).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('maps a successful response into AssetPrice entries', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ bitcoin: { usd: 50000, usd_24h_change: 10, usd_24h_vol: 1e9, usd_market_cap: 1e12 } })
    )
    const result = await fetchCryptoPrices(['BTC'])
    expect(result).toHaveLength(1)
    expect(result[0].symbol).toBe('BTC')
    expect(result[0].price).toBe(50000)
    expect(result[0].changePercent24h).toBe(10)
    // prevPrice = 50000 / 1.10 ; change24h = 50000 - prevPrice
    expect(result[0].change24h).toBeCloseTo(50000 - 50000 / 1.1, 5)
  })

  it('handles a -100% change without dividing by zero', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse({ bitcoin: { usd: 0.0001, usd_24h_change: -100 } })
    )
    const result = await fetchCryptoPrices(['BTC'])
    expect(result).toMatchObject([{ price: 0.0001, change24h: 0, changePercent24h: -100 }])
  })

  it('skips a requested symbol missing from the response payload', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({}))
    const result = await fetchCryptoPrices(['BTC'])
    expect(result).toEqual([])
  })

  it('keeps only finite positive USD prices in a mixed response', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({
      bitcoin: { usd: 50_000 },
      ethereum: { usd: null },
      solana: { usd_24h_change: 3 },
      ripple: { usd: 0 },
      binancecoin: { usd: -1 },
      cardano: { usd: Infinity },
      avalanche: { usd: NaN },
      polkadot: { usd: '7' },
      chainlink: { usd: 12 },
    }))

    await expect(fetchCryptoPrices(['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA', 'AVAX', 'DOT', 'LINK']))
      .resolves.toMatchObject([{ symbol: 'BTC', price: 50_000 }, { symbol: 'LINK', price: 12 }])
  })

  it('throws when the HTTP response is not ok', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({}, false))
    await expect(fetchCryptoPrices(['BTC'])).rejects.toThrow('CoinGecko 500')
  })

  it('throws when the response body is not a plain object', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse([1, 2, 3]))
    await expect(fetchCryptoPrices(['BTC'])).rejects.toThrow('unexpected response format')
  })
})

describe('fetchCryptoCloses', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('gives every day its own close: a point at midnight ends the day before, the last one is the current price', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ prices: [
      [Date.parse('2026-12-23T00:00:00Z'), 4.4],
      [Date.parse('2026-12-24T00:00:00Z'), 4.3],
      [Date.parse('2026-12-24T13:00:40Z'), 4.5],
    ] })))
    expect(await fetchCryptoCloses('UNI')).toEqual([
      { time: '2026-12-22', close: 4.4 }, { time: '2026-12-23', close: 4.3 }, { time: '2026-12-24', close: 4.5 },
    ])
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('/coins/uniswap/market_chart?vs_currency=usd&days=365')
  })

  it('throws when the download fails, so it is not taken for an empty history', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, false)))
    await expect(fetchCryptoCloses('UNI')).rejects.toThrow('CoinGecko closes 500')
  })
})

describe('fetchCryptoOHLC', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('throws for an unknown symbol without calling fetch', async () => {
    await expect(fetchCryptoOHLC('NOT_A_COIN')).rejects.toThrow('Unknown coin')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('maps [ts, o, h, l, c] tuples into OHLC bars', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse([[1700000000000, 100, 110, 90, 105]])
    )
    const bars = await fetchCryptoOHLC('BTC')
    expect(bars).toHaveLength(1)
    expect(bars[0]).toMatchObject({ open: 100, high: 110, low: 90, close: 105, source: 'CoinGecko' })
  })

  it('filters out a tuple with a non-finite timestamp', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      jsonResponse([[NaN, 100, 110, 90, 105], [1700000000000, 100, 110, 90, 105]])
    )
    const bars = await fetchCryptoOHLC('BTC')
    expect(bars).toHaveLength(1)
  })

  it('aggregates chart candles chronologically for each UTC day, including the midnight close', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse([
      [Date.parse('2026-12-03T08:00:00Z'), 112, 115, 109, 113],
      [Date.parse('2026-12-04T00:00:00Z'), 113, 114, 100, 103],
      [Date.parse('2026-12-03T04:00:00Z'), 105, 118, 104, 112],
      [Date.parse('2026-12-04T04:00:00Z'), 103, 116, 102, 110],
    ]))

    const bars = await fetchCryptoOHLC('BTC', 7, 'day')

    expect(bars).toMatchObject([
      { time: '2026-12-03', open: 105, high: 118, low: 100, close: 103, source: 'CoinGecko', quality: 'live' },
      { time: '2026-12-04', open: 103, high: 116, low: 102, close: 110, source: 'CoinGecko', quality: 'live' },
    ])
  })

  it('throws when the HTTP response is not ok', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({}, false))
    await expect(fetchCryptoOHLC('BTC')).rejects.toThrow('CoinGecko OHLC 500')
  })

  it('throws when the response body is not an array', async () => {
    ;(fetch as ReturnType<typeof vi.fn>).mockResolvedValue(jsonResponse({ not: 'an array' }))
    await expect(fetchCryptoOHLC('BTC')).rejects.toThrow('unexpected response format')
  })
})
