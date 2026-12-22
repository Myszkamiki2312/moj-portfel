import { NextRequest, NextResponse } from 'next/server'
import { tradingViewNews } from '@/lib/adapters/tradingviewNews'
import { assetNews } from '@/lib/adapters/yahooSearch'
import { cleanSymbol } from '@/lib/markets'
import { mergeNews } from '@/lib/utils/newsMatch'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const symbol = cleanSymbol(req.nextUrl.searchParams.get('symbol') ?? '')
  const type = req.nextUrl.searchParams.get('type') === 'crypto' ? 'crypto' : 'stock'
  if (!symbol) return NextResponse.json({ error: 'Brak symbolu' }, { status: 400 })

  const results = await Promise.allSettled([tradingViewNews(symbol, type), assetNews(symbol, type)])
  const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
  for (const result of results) if (result.status === 'rejected') console.error('Asset news error:', result.reason)
  if (!loaded.length) return NextResponse.json({ error: 'Wiadomości są niedostępne' }, { status: 503 })

  return NextResponse.json(mergeNews(...loaded), {
    // A partial answer should not stay for long.
    headers: { 'Cache-Control': `public, s-maxage=${loaded.length === results.length ? 600 : 60}, stale-while-revalidate=1200` },
  })
}
