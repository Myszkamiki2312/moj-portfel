import { NextRequest, NextResponse } from 'next/server'
import { fetchMovers } from '@/lib/adapters/tradingviewMarket'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const data = await fetchMovers(req.nextUrl.searchParams.get('market') === 'us' ? 'us' : 'pl')
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=240' },
    })
  } catch (err) {
    console.error('movers API error:', err)
    return NextResponse.json({ error: 'Dane rynku są niedostępne' }, { status: 503 })
  }
}
