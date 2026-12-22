import { NextRequest, NextResponse } from 'next/server'
import { getHistory } from '@/lib/adapters'
import { chartRange, cleanSymbol } from '@/lib/markets'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const symbol = cleanSymbol(searchParams.get('symbol') ?? '') || 'BTC'
  const type = searchParams.get('type') === 'stock' ? 'stock' : 'crypto'
  const range = chartRange(searchParams.get('range'))

  try {
    const maxAge = range.intraday ? 60 : 300
    return NextResponse.json(await getHistory(symbol, type, range), {
      headers: { 'Cache-Control': `public, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 2}` },
    })
  } catch (err) {
    console.error('Chart API error:', err)
    return NextResponse.json([], { status: 200 })
  }
}
