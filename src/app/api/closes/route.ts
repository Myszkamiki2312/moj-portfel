import { NextRequest, NextResponse } from 'next/server'
import { getDailyCloses } from '@/lib/adapters'
import { cleanSymbol } from '@/lib/markets'

export const dynamic = 'force-dynamic'

/** Daily closes since the start of a year: whole years let visitors share cached answers. */
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl
  const symbol = cleanSymbol(searchParams.get('symbol') ?? '')
  const year = Number(searchParams.get('year'))
  if (!symbol || !Number.isInteger(year) || year < 1970 || year > new Date().getUTCFullYear()) {
    return NextResponse.json({ error: 'Nieprawidłowy symbol lub rok' }, { status: 400 })
  }
  try {
    const closes = await getDailyCloses(symbol, searchParams.get('type') === 'crypto' ? 'crypto' : 'stock', year)
    return NextResponse.json(closes, {
      headers: { 'Cache-Control': closes.length ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'no-store' },
    })
  } catch (err) {
    console.error('Closes API error:', err)
    return NextResponse.json({ error: 'Historia cen jest niedostępna' }, { status: 503 })
  }
}
