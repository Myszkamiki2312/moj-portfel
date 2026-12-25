'use client'

import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { useStore } from '@/lib/store/useStore'
import type { PriceAlert, WatchlistEntry } from '@/types'

const STATUS_URL = '/api/background-alerts'
const MAX_BACKGROUND_ALERTS = 50

interface BackgroundStatus {
  available: boolean
  publicKey?: string
  paired?: boolean
  activeIds?: string[]
  triggeredIds?: string[]
  deliveryError?: boolean
}

interface BackgroundPriceAlert {
  id: string
  symbol: string
  type: WatchlistEntry['type']
  currency: string
  targetPrice: number
  direction: PriceAlert['direction']
}

class BackgroundRequestError extends Error {
  constructor(readonly status: number) {
    super(status === 401 || status === 403 ? 'Sprawdź kod parowania lub sparuj to urządzenie ponownie.' : 'Nie udało się połączyć z usługą alertów w tle.')
  }
}

async function requestBackgroundStatus(url: string, init?: RequestInit): Promise<BackgroundStatus> {
  const response = await fetch(url, { ...init, cache: 'no-store', credentials: 'same-origin' })
  if (!response.ok) throw new BackgroundRequestError(response.status)
  const status: BackgroundStatus = await response.json()
  if (typeof status?.available !== 'boolean' || (status.paired &&
      [status.activeIds, status.triggeredIds].some(ids => !Array.isArray(ids) || !ids.every(id => typeof id === 'string')))) {
    throw new Error('Nie można odczytać stanu alertów w tle.')
  }
  return status
}

function pushKey(publicKey?: string): ArrayBuffer | undefined {
  if (!publicKey || !/^[A-Za-z0-9_-]+={0,2}$/.test(publicKey)) return undefined
  try {
    const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0))
    return bytes.length === 65 && bytes[0] === 4 ? bytes.buffer : undefined
  } catch {
    return undefined
  }
}

function alertsForBackground(alerts: PriceAlert[], watchlist: WatchlistEntry[], quoteCurrencies: Record<string, string>): BackgroundPriceAlert[] {
  const types = new Map(watchlist.map(entry => [entry.symbol, entry.type]))
  const knownCurrencies = typeof Intl.supportedValuesOf === 'function' ? new Set(Intl.supportedValuesOf('currency')) : undefined
  return alerts.flatMap(alert => {
    const type = types.get(alert.symbol)
    const currency = alert.currency ?? quoteCurrencies[alert.symbol]
    if (!alert.active || alert.triggered || !type || !/^[A-Za-z0-9._-]{1,100}$/.test(alert.id) || !/^[A-Z0-9.-]{1,12}$/.test(alert.symbol) ||
        !/^[A-Z]{3}$/.test(currency ?? '') || (currency !== 'GBX' && knownCurrencies && !knownCurrencies.has(currency)) ||
        !Number.isFinite(alert.targetPrice) || alert.targetPrice <= 0) return []
    return [{ id: alert.id, type, currency, symbol: alert.symbol, targetPrice: alert.targetPrice, direction: alert.direction }]
  })
}

export default function BackgroundAlerts({ quoteCurrencies }: { quoteCurrencies: Record<string, string> }) {
  const alerts = useStore(state => state.alerts)
  const watchlist = useStore(state => state.watchlist)
  const pendingIds = useStore(state => state.pendingBackgroundAlertIds)
  const managedIds = useStore(state => state.backgroundAlertIds)
  const pairingInput = useRef<HTMLInputElement>(null)
  const operation = useRef(false)
  /** Alerts this device has had. Ids it never had may belong to another device and are not deleted ones. */
  const seenIds = useRef(new Set<string>())
  const attempted = useRef('')
  const [pushManager, setPushManager] = useState<PushManager>()
  const [pushSupported, setPushSupported] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string>()
  const { data: status, error: statusError, mutate } = useSWR<BackgroundStatus>(STATUS_URL, requestBackgroundStatus, {
    refreshInterval: current => current?.paired && current.activeIds?.length ? 10 * 60_000 : 0,
    shouldRetryOnError: false,
  })

  useEffect(() => {
    const supported = window.isSecureContext && 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator
    setPushSupported(supported)
    if (!supported) return
    let active = true
    void navigator.serviceWorker.ready.then(registration => {
      if (active) setPushManager(registration.pushManager)
    }, () => {
      if (active) setPushSupported(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!operation.current && status?.paired) {
      useStore.getState().syncBackgroundAlerts(status.activeIds ?? [], status.triggeredIds ?? [])
    }
  }, [status])

  const applyStatus = async (next: BackgroundStatus) => {
    if (next.paired) useStore.getState().syncBackgroundAlerts(next.activeIds ?? [], next.triggeredIds ?? [])
    await mutate(next, { revalidate: false })
  }

  const run = async (work: () => Promise<void>) => {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setMessage(undefined)
    try {
      await work()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Operacja alertów w tle nie powiodła się.')
    } finally {
      operation.current = false
      setBusy(false)
    }
  }

  const save = () => run(async () => {
    const code = pairingInput.current?.value.trim()
    if (pairingInput.current) pairingInput.current.value = ''
    if (!status?.paired && !code) throw new Error('Wpisz kod parowania.')
    const applicationServerKey = pushKey(status?.publicKey)
    if (!applicationServerKey || !pushManager) throw new Error('Powiadomienia Web Push nie są jeszcze gotowe.')

    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
    if (permission !== 'granted') throw new Error('Zezwól na powiadomienia w ustawieniach aplikacji lub przeglądarki.')

    const browserSubscription = await pushManager.getSubscription()
      ?? await pushManager.subscribe({ applicationServerKey, userVisibleOnly: true })
    const { endpoint, keys } = browserSubscription.toJSON()
    if (!endpoint || !keys?.auth || !keys.p256dh) throw new Error('Przeglądarka zwróciła niepełną subskrypcję.')

    const store = useStore.getState()
    const selected = alertsForBackground(store.alerts, store.watchlist, quoteCurrencies).slice(0, MAX_BACKGROUND_ALERTS)
    if (!selected.length) throw new Error('Dodaj aktywny alert z potwierdzoną walutą i symbolem z watchlisty.')
    const ids = selected.map(alert => alert.id)
    const newlyHeld = ids.filter(id => !store.pendingBackgroundAlertIds.includes(id))
    store.holdBackgroundAlerts(ids)

    try {
      const next = await requestBackgroundStatus(STATUS_URL, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(!status?.paired && code ? { Authorization: `Bearer ${code}` } : {}),
        },
        body: JSON.stringify({ subscription: { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } }, alerts: selected }),
      })
      if (!next.paired) throw new Error('Brak potwierdzenia zapisu alertów w tle.')
      await applyStatus(next)
      setMessage('Zapisano alerty w tle.')
    } catch (error) {
      // A transport error may have occurred after the server committed the new list.
      try {
        const latest = await requestBackgroundStatus(STATUS_URL)
        await applyStatus(latest)
      } catch {
        // Keep the hold until the server confirms which IDs it owns.
      }
      if (error instanceof BackgroundRequestError && error.status >= 400 && error.status < 500) {
        store.releaseBackgroundAlerts(newlyHeld)
      }
      throw error
    }
  })

  const stopMonitoring = async () => {
    const next = await requestBackgroundStatus(STATUS_URL, { method: 'DELETE' })
    if (!next.paired) throw new Error('Nie udało się potwierdzić zatrzymania monitoringu.')
    await applyStatus(next)
    try {
      const subscription = await pushManager?.getSubscription()
      if (subscription && !await subscription.unsubscribe()) throw new Error('Unsubscribe failed')
    } catch {
      setMessage('Zatrzymano alerty w tle. Przeglądarka nie potwierdziła usunięcia subskrypcji.')
      return
    }
    setMessage('Zatrzymano alerty w tle. Aktywne alerty mogą znów działać lokalnie.')
  }
  const stop = () => run(stopMonitoring)

  /** Stops the server from watching alerts that were deleted here through the cloud, a backup or another tab. */
  const dropDeleted = (deletedIds: string[]) => run(async () => {
    try {
      const latest = await requestBackgroundStatus(STATUS_URL)
      const keptIds = (latest.activeIds ?? []).filter(id => !deletedIds.includes(id))
      const store = useStore.getState()
      const kept = alertsForBackground(store.alerts, store.watchlist, quoteCurrencies).filter(alert => keptIds.includes(alert.id))
      // The list replaces the one on the server, so an alert that cannot be described here must not vanish from it.
      const complete = keptIds.every(id => kept.some(alert => alert.id === id) || store.alerts.some(alert => alert.id === id && (!alert.active || alert.triggered)))
      if (!latest.paired || !complete || keptIds.length === latest.activeIds?.length) return await applyStatus(latest)
      if (!kept.length) return await stopMonitoring()
      await applyStatus(await requestBackgroundStatus(STATUS_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alerts: kept }),
      }))
    } catch {
      // Without a connection the panel still asks to save the changes.
    }
  })

  useEffect(() => {
    for (const alert of alerts) seenIds.current.add(alert.id)
    const deletedIds = managedIds.filter(id => seenIds.current.has(id) && !alerts.some(alert => alert.id === id))
    if (!status?.paired || busy || operation.current) return
    // One attempt for each change; a failure must not repeat itself.
    const key = deletedIds.join()
    if (key === attempted.current) return
    attempted.current = key
    if (deletedIds.length) void dropDeleted(deletedIds)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers are new on every render
  }, [alerts, managedIds, status, busy])

  const refresh = () => run(async () => {
    const next = await requestBackgroundStatus(STATUS_URL)
    await applyStatus(next)
    if (!next.paired && pendingIds.length) setMessage('Sparuj urządzenie ponownie, aby sprawdzić zapis alertów.')
  })

  const eligible = alertsForBackground(alerts, watchlist, quoteCurrencies)
  const selected = eligible.slice(0, MAX_BACKGROUND_ALERTS)
  const activeIds = status?.activeIds ?? []
  const needsSave = status?.paired && (activeIds.length !== selected.length || selected.some(alert => !activeIds.includes(alert.id)))

  return (
    <details className="border-t border-line px-4 py-3 text-xs text-muted">
      <summary className="cursor-pointer font-medium hover:text-ink">Alerty w tle{status?.paired ? ` (${activeIds.length})` : ''}</summary>
      <div className="flex flex-col gap-2 pt-3">
        {statusError ? <p>Nie można sprawdzić stanu alertów w tle.</p> : !status ? <p>Sprawdzanie stanu alertów w tle…</p> : !status.available ? (
          <p>Monitorowanie w tle jest niedostępne.</p>
        ) : (
          <>
            <p>Serwer sprawdza zapisane alerty, kiedy dashboard jest zamknięty. Powiadomienia trafiają na sparowane urządzenie.</p>
            {pushSupported === false && <p>Web Push jest niedostępny w tym widoku. Na iPhonie dodaj dashboard do ekranu początkowego i otwórz go stamtąd.</p>}
            {!status.paired && <label className="flex items-center gap-2">Kod parowania<input ref={pairingInput} type="password" autoComplete="off" className="field flex-1" /></label>}
            <p>Gotowe do zapisu: {selected.length}. Do tła trafiają aktywne alerty z walutą i symbolem z watchlisty.</p>
            {eligible.length > MAX_BACKGROUND_ALERTS && <p>Monitorowanie w tle obejmie pierwsze {MAX_BACKGROUND_ALERTS} kwalifikujących się alertów.</p>}
            {needsSave && <p>Zapisz zmiany, aby zaktualizować listę monitorowaną przez serwer.</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !pushManager || !pushKey(status.publicKey) || !eligible.length} onClick={() => void save()} className="btn-primary">
                {status.paired ? 'Zapisz alerty w tle' : 'Sparuj i zapisz alerty'}
              </button>
              {status.paired && <button type="button" disabled={busy} onClick={() => void stop()} className="btn">Zatrzymaj alerty w tle</button>}
            </div>
            {status.deliveryError && <p className="text-warn">Usługa zgłosiła problem z dostarczeniem powiadomienia. Zatrzymaj alerty w tle i zapisz je ponownie, aby odnowić parowanie.</p>}
          </>
        )}
        {pendingIds.length > 0 && <p className="text-warn">Część alertów czeka na potwierdzenie serwera.</p>}
        {(statusError || pendingIds.length > 0) && <button type="button" disabled={busy} onClick={() => void refresh()} className="btn self-start">Odśwież stan alertów</button>}
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  )
}
