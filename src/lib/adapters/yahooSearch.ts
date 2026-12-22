import { polishName } from '@/lib/utils/companyName'
import type { NewsItem, SymbolMatch } from '@/types'
import { cleanSymbol, marketInstrument } from '@/lib/markets'
import { fetchFresh } from '@/lib/utils/fetchFresh'
import { getCoinId } from './coingecko'

const BASE = 'https://query1.finance.yahoo.com'

async function yahooJson(path: string, revalidate: number): Promise<unknown> {
  const response = await fetchFresh(`${BASE}${path}`, revalidate, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`Yahoo ${response.status}`)
  return response.json()
}

interface YahooSearch {
  quotes?: { symbol?: string; longname?: string; shortname?: string; quoteType?: string; exchDisp?: string }[]
  news?: { uuid?: string; title?: string; publisher?: string; link?: string; providerPublishTime?: number; relatedTickers?: string[] }[]
}

export async function searchSymbols(query: string): Promise<SymbolMatch[]> {
  const { quotes = [] } = await yahooJson(`/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0`, 3600) as YahooSearch
  return quotes.flatMap<SymbolMatch>(({ symbol = '', longname, shortname, quoteType, exchDisp }) => {
    const name = longname ?? shortname ?? symbol
    if (quoteType === 'CRYPTOCURRENCY') {
      const coin = symbol.replace(/-USD$/, '')
      return coin !== symbol && getCoinId(coin) ? [{ symbol: coin, name: name.replace(/ USD$/, ''), type: 'crypto' }] : []
    }
    const instrument = marketInstrument(symbol)
    if (instrument) return [{ symbol, name: instrument.name, type: 'stock', exchange: instrument.kind }]
    if ((quoteType !== 'EQUITY' && quoteType !== 'ETF') || cleanSymbol(symbol) !== symbol) return []
    return [{ symbol, name: polishName(name), type: 'stock', exchange: exchDisp }]
  })
}

/** Symbols that Yahoo readers viewed together with this one. */
export async function relatedSymbols(symbol: string): Promise<string[]> {
  const body = await yahooJson(`/v6/finance/recommendationsbysymbol/${encodeURIComponent(symbol)}`, 86_400) as
    { finance?: { result?: { recommendedSymbols?: { symbol?: string }[] }[] } }
  return (body.finance?.result?.[0]?.recommendedSymbols ?? [])
    .flatMap(item => item.symbol && cleanSymbol(item.symbol) === item.symbol ? [item.symbol] : [])
}

export async function assetNews(symbol: string, type: 'stock' | 'crypto'): Promise<NewsItem[]> {
  const ticker = type === 'crypto' ? `${symbol}-USD` : symbol
  const { news = [] } = await yahooJson(`/v1/finance/search?q=${encodeURIComponent(ticker)}&quotesCount=0&newsCount=15`, 300) as YahooSearch
  return news.flatMap(item => {
    // Without a match Yahoo pads the answer with general headlines.
    if (!item.title || !item.providerPublishTime || !item.link?.startsWith('https://') || !item.relatedTickers?.includes(ticker)) return []
    return [{
      id: item.uuid ?? item.link,
      title: item.title,
      summary: '',
      source: item.publisher ?? 'Yahoo Finance',
      url: item.link,
      publishedAt: new Date(item.providerPublishTime * 1000).toISOString(),
      language: 'en' as const,
    }]
  })
}
