import { NextRequest, NextResponse } from 'next/server'
import { parseAlertSetup, privateStatus } from '@/lib/backgroundAlerts/model'
import { getBackgroundAlertsSettings, hasBearer, hasOwnerCookie, OWNER_COOKIE, ownerCookieValue } from '@/lib/backgroundAlerts/settings'
import { readJsonBody } from '@/lib/utils/readJsonBody'
import { readBackgroundAlertState, updateBackgroundAlertState } from '@/lib/backgroundAlerts/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const headers = { 'Cache-Control': 'no-store' }
const maximumBodyBytes = 32 * 1024

function permittedMutation(request: NextRequest, ownerToken: string): boolean {
  if (hasBearer(request, ownerToken)) return true
  const origin = request.headers.get('origin')
  return (!origin || origin === request.nextUrl.origin) &&
    hasOwnerCookie(request.cookies.get(OWNER_COOKIE)?.value, ownerToken)
}

export async function GET(request: NextRequest) {
  const settings = getBackgroundAlertsSettings()
  if (!settings) return NextResponse.json({ available: false }, { headers })
  const { publicKey } = settings.vapidDetails
  if (!hasOwnerCookie(request.cookies.get(OWNER_COOKIE)?.value, settings.ownerToken)) {
    return NextResponse.json({ available: true, publicKey }, { headers })
  }
  try {
    const { state } = await readBackgroundAlertState()
    return NextResponse.json(privateStatus(publicKey, state), { headers })
  } catch {
    return NextResponse.json({ available: true, publicKey, error: 'Stan alertów jest chwilowo niedostępny.' }, { headers, status: 503 })
  }
}

export async function PUT(request: NextRequest) {
  const settings = getBackgroundAlertsSettings()
  if (!settings) return NextResponse.json({ available: false }, { headers, status: 503 })
  if (!permittedMutation(request, settings.ownerToken)) {
    return NextResponse.json({ error: 'Brak autoryzacji.' }, { headers, status: 401 })
  }
  const paired = hasOwnerCookie(request.cookies.get(OWNER_COOKIE)?.value, settings.ownerToken)
  const setup = parseAlertSetup(await readJsonBody(request, maximumBodyBytes))
  if (!setup || (!paired && !setup.subscription)) {
    return NextResponse.json({ error: 'Nieprawidłowa subskrypcja lub lista alertów.' }, { headers, status: 400 })
  }
  try {
    const next = await updateBackgroundAlertState(state => {
      const subscription = setup.subscription ?? state.subscription
      if (!subscription) return { result: null }

      const nextState = {
        ...state,
        ...setup,
        subscription,
        deliveryError: setup.subscription && setup.subscription.endpoint !== state.subscription?.endpoint
          ? false
          : state.deliveryError,
      }
      return { state: nextState, result: nextState }
    })
    if (!next) return NextResponse.json({ error: 'Zapis wymaga subskrypcji powiadomień.' }, { headers, status: 400 })

    const response = NextResponse.json(privateStatus(settings.vapidDetails.publicKey, next), { headers })
    response.cookies.set(OWNER_COOKIE, ownerCookieValue(settings.ownerToken), {
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/background-alerts',
      maxAge: 365 * 24 * 60 * 60,
    })
    return response
  } catch {
    return NextResponse.json({ error: 'Nie udało się zapisać ustawień alertów.' }, { headers, status: 503 })
  }
}

export async function DELETE(request: NextRequest) {
  const settings = getBackgroundAlertsSettings()
  if (!settings) return NextResponse.json({ available: false }, { headers, status: 503 })
  if (!permittedMutation(request, settings.ownerToken)) {
    return NextResponse.json({ error: 'Brak autoryzacji.' }, { headers, status: 401 })
  }
  try {
    const stopped = await updateBackgroundAlertState(state => {
      const next = { ...state, subscription: undefined, alerts: [] }
      return { state: state.subscription ? next : undefined, result: next }
    })
    const { publicKey } = settings.vapidDetails
    return NextResponse.json(hasOwnerCookie(request.cookies.get(OWNER_COOKIE)?.value, settings.ownerToken)
      ? privateStatus(publicKey, stopped)
      : { available: true, publicKey }, { headers })
  } catch {
    return NextResponse.json({ error: 'Nie udało się zatrzymać alertów.' }, { headers, status: 503 })
  }
}
