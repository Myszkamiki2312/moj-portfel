import { NextRequest, NextResponse } from 'next/server'
import { getPrices } from '@/lib/adapters'
import { cleanSymbol } from '@/lib/markets'
import { getMockPrices } from '@/lib/adapters/mock'
import { PRICE_SYMBOLS_PER_REQUEST } from '@/lib/utils/watchlistPrices'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const symbolsParam = searchParams.get('symbols')

  if (!symbolsParam) {
    return NextResponse.json(getMockPrices(), {
      headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' },
    })
  }

  const symbols = symbolsParam.split(',').slice(0, PRICE_SYMBOLS_PER_REQUEST).map(s => {
    const [raw, type] = s.split(':')
    const symbol = cleanSymbol(raw)
    return { symbol, type: (type === 'stock' ? 'stock' : 'crypto') as 'stock' | 'crypto' }
  }).filter(s => s.symbol.length > 0)

  try {
    const prices = await getPrices(symbols)
    return NextResponse.json(prices, {
      headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' },
    })
  } catch (err) {
    console.error('Prices API error:', err)
    return NextResponse.json(
      getMockPrices().filter(p => symbols.some(s => s.symbol === p.symbol)),
      { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' } }
    )
  }
}
