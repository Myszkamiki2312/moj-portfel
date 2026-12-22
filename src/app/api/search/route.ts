import { NextRequest, NextResponse } from 'next/server'
import { searchAssets } from '@/lib/adapters/search'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const query = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 40)
  if (query.length < 2) return NextResponse.json([])
  try {
    return NextResponse.json(await searchAssets(query), {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' },
    })
  } catch (err) {
    console.error('Search API error:', err)
    return NextResponse.json({ error: 'Wyszukiwarka jest niedostępna' }, { status: 503 })
  }
}
