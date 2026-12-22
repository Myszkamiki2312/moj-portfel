import type { NewsItem } from '@/types'
import { fetchFresh } from '@/lib/utils/fetchFresh'
import { candidatesFor, scannerRows } from './tradingview'

const HEADLINES_URL = 'https://news-headlines.tradingview.com/v2/headlines'
const SITE_URL = 'https://pl.tradingview.com'
// Small companies are rarely written about, so older news is still useful.
const MAX_AGE_MS = 365 * 86_400_000
// English headlines outnumber Polish ones and would push them out.
const LIMITS = { pl: 30, en: 15 }

interface Headline {
  id?: string
  title?: string
  source?: string
  published?: number
  link?: string
  storyPath?: string
}

async function listedTicker(symbol: string, type: 'stock' | 'crypto'): Promise<string | undefined> {
  const tickers = candidatesFor(symbol, type)
  if (tickers.length === 1) return tickers[0]
  const rows = await scannerRows('global', { symbols: { tickers }, columns: ['name'] })
  return tickers.find(ticker => rows.some(row => row.s === ticker))
}

async function headlines(ticker: string, language: 'pl' | 'en'): Promise<NewsItem[]> {
  const response = await fetchFresh(`${HEADLINES_URL}?client=web&lang=${language}&symbol=${encodeURIComponent(ticker)}`, 300, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`TradingView news ${response.status}`)
  const { items = [] } = await response.json() as { items?: Headline[] }
  return items.flatMap<NewsItem>(({ id, title, source, published, link, storyPath }) => {
    // Agency stories have no publisher page, only one on TradingView.
    const url = link?.startsWith('https://') ? link : storyPath?.startsWith('/news/') ? SITE_URL + storyPath : undefined
    if (!title || !published || !url || Date.now() - published * 1000 > MAX_AGE_MS) return []
    return [{
      id: id ?? url,
      title,
      summary: '',
      source: source ?? 'TradingView',
      url,
      publishedAt: new Date(published * 1000).toISOString(),
      ...(language === 'en' ? { language } : {}),
    }]
  }).slice(0, LIMITS[language])
}

/** News that TradingView assigned to this very asset, in Polish and English. */
export async function tradingViewNews(symbol: string, type: 'stock' | 'crypto'): Promise<NewsItem[]> {
  const ticker = await listedTicker(symbol, type)
  if (!ticker) return []
  const results = await Promise.allSettled([headlines(ticker, 'pl'), headlines(ticker, 'en')])
  const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
  if (!loaded.length) throw new Error('TradingView news is unavailable')
  return loaded.flat()
}
