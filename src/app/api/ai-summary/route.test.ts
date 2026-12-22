// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AssetPrice } from '@/types'
import { getPrices } from '@/lib/adapters'
import { GET } from './route'

vi.mock('@/lib/adapters', () => ({ getPrices: vi.fn() }))

const quote = (symbol: string, changePercent24h: number, patch: Partial<AssetPrice> = {}): AssetPrice => ({
  symbol, name: symbol, price: 100, change24h: 0, changePercent24h, turnover24h: 0, marketCap: 0,
  type: 'stock', currency: 'USD', lastUpdated: '', quality: 'delayed', ...patch,
})

beforeEach(() => {
  vi.stubEnv('GROQ_API_KEY', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
  vi.stubEnv('OPENAI_API_KEY', '')
  vi.mocked(getPrices).mockResolvedValue([
    quote('NVDA', -5), quote('BTC', -1, { type: 'crypto' }), quote('ETH', -3, { type: 'crypto' }),
    quote('XLK', -3.1), quote('XLE', 1.3), quote('XLF', 9, { quality: 'demo' }),
  ])
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

const expectedSectors = [
  { name: 'Technologia', performance: -3.1, basis: 'ETF XLK' },
  { name: 'Energia', performance: 1.3, basis: 'ETF XLE' },
  { name: 'Krypto', performance: -2, basis: 'Średnia: BTC, ETH' },
]

it('takes sectors from real quotes and keeps their ETFs out of the asset average', async () => {
  const summary = await (await GET()).json()
  expect(summary.sectors).toEqual(expectedSectors)
  expect(summary.summary).toContain('−3,00%')
  expect(summary.keyPoints).toContain('Najlepszy wynik: BTC −1,00%')
})

it('replaces sector numbers made up by the model', async () => {
  vi.stubEnv('GROQ_API_KEY', 'test-key')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify({
    sentiment: 'bearish', sentimentScore: 30, summary: 'Spadki.', keyPoints: [], sectors: [{ name: 'Technologia', performance: 1.5 }],
  }) } }] })))
  const summary = await (await GET()).json()
  expect(summary).toMatchObject({ isDemo: false, summary: 'Spadki.' })
  expect(summary.sectors).toEqual(expectedSectors)
})
