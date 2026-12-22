import { NextRequest, NextResponse } from 'next/server'
import { fetchEarnings } from '@/lib/adapters/tradingviewMarket'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const data = await fetchEarnings(req.nextUrl.searchParams.get('market') === 'us' ? 'us' : 'pl')
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200' },
    })
  } catch (err) {
    console.error('earnings API error:', err)
    return NextResponse.json({ error: 'Dane rynku są niedostępne' }, { status: 503 })
  }
}
