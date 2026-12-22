import { NextRequest, NextResponse } from 'next/server'
import { fetchDetails } from '@/lib/adapters/tradingviewMarket'
import { assetNews, relatedSymbols } from '@/lib/adapters/yahooSearch'
import { cleanSymbol, marketInstrument } from '@/lib/markets'

export const dynamic = 'force-dynamic'

const COINS = ['BTC', 'ETH', 'SOL', 'XRP', 'ADA']

export async function GET(req: NextRequest) {
  const symbol = cleanSymbol(req.nextUrl.searchParams.get('symbol') ?? '')
  const type = req.nextUrl.searchParams.get('type') === 'crypto' ? 'crypto' : 'stock'
  if (!symbol) return NextResponse.json({ error: 'Brak symbolu' }, { status: 400 })

  const related = type === 'crypto' ? COINS.filter(coin => coin !== symbol)
    : marketInstrument(symbol) ? [] : relatedSymbols(symbol).catch(() => [])
  const [details, similar, news] = await Promise.all([
    fetchDetails(symbol, type).catch(err => { console.error('Details API error:', err); return null }),
    related,
    assetNews(symbol, type).catch(() => []),
  ])
  if (!details && !similar.length && !news.length) return NextResponse.json({ error: 'Brak danych o aktywie' }, { status: 404 })

  return NextResponse.json({ ...(details ?? { annual: [], quarterly: [] }), related: similar.slice(0, 5), news }, {
    headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
  })
}
