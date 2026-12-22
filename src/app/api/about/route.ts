import { NextRequest, NextResponse } from 'next/server'
import { describeAsset } from '@/lib/adapters/wikipedia'
import { cleanSymbol } from '@/lib/markets'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const symbol = cleanSymbol(req.nextUrl.searchParams.get('symbol') ?? '')
  if (!symbol) return NextResponse.json({ error: 'Brak symbolu' }, { status: 400 })
  try {
    const about = await describeAsset(symbol, req.nextUrl.searchParams.get('type') === 'crypto' ? 'crypto' : 'stock')
    // Wikipedia limits request rates, and descriptions rarely change.
    return NextResponse.json(about, {
      headers: { 'Cache-Control': `public, s-maxage=${about ? 2_592_000 : 86_400}, stale-while-revalidate=2592000` },
    })
  } catch (err) {
    console.error('About API error:', err)
    return NextResponse.json({ error: 'Opis jest niedostępny' }, { status: 503 })
  }
}
