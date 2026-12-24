import { NextResponse } from 'next/server'
import { checkBackgroundAlerts } from '@/lib/backgroundAlerts/check'
import { getBackgroundAlertsSettings } from '@/lib/backgroundAlerts/settings'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

/** Called by Vercel Schedules only: the trigger in vercel.json gives this route no public address. */
export async function POST() {
  const settings = getBackgroundAlertsSettings()
  if (!settings) return NextResponse.json({ available: false }, { status: 503 })
  // A failure must reach the schedule history in Vercel, so it is not caught here.
  return NextResponse.json(await checkBackgroundAlerts(settings.vapidDetails))
}
