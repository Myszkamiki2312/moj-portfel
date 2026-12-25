import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import BackgroundAlerts from './BackgroundAlerts'

it('pairs on explicit click, suppresses local alerts and unsubscribes only after the server stops', async () => {
  const original = useStore.getState()
  const registration = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  const subscription = { endpoint: 'https://push.example/endpoint', keys: { auth: 'test-auth', p256dh: 'test-public' } }
  const unsubscribe = vi.fn(async () => true)
  const subscribe = vi.fn(async () => ({ toJSON: () => subscription, unsubscribe }))
  const getSubscription = vi.fn(async () => ({ toJSON: () => subscription, unsubscribe }))
    .mockResolvedValueOnce(null as unknown as { toJSON: () => typeof subscription; unsubscribe: typeof unsubscribe })
  const permission = vi.fn(async () => 'granted')
  const publicKey = btoa(`\x04${'a'.repeat(64)}`).replace(/=+$/, '')
  let resolveSave: ((response: Response) => void) | undefined
  let resolveStop: ((response: Response) => void) | undefined
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit): Promise<Response> => {
    if (init?.method === 'PUT') return new Promise(resolve => { resolveSave = resolve })
    if (init?.method === 'DELETE') return new Promise(resolve => { resolveStop = resolve })
    return Response.json({ available: true, publicKey })
  })
  useStore.setState({
    watchlist: [{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' }],
    alerts: [
      { id: 'real-alert', symbol: 'BTC', targetPrice: 100, currency: 'USD', direction: 'above', active: true, triggered: false, createdAt: '' },
      { id: 'local-alert', symbol: 'ETH', targetPrice: 200, currency: 'USD', direction: 'above', active: true, triggered: false, createdAt: '' },
    ],
    backgroundAlertIds: [], pendingBackgroundAlertIds: [], backgroundTriggeredIds: [],
  })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: permission })
  vi.stubGlobal('PushManager', function PushManager() {})
  vi.stubGlobal('fetch', fetchMock)
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager: { subscribe, getSubscription } }) },
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  const button = (label: string) => [...container.querySelectorAll('button')].find(item => item.textContent === label)

  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map() }}><BackgroundAlerts quoteCurrencies={{}} /></SWRConfig>))
    expect(permission).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
    const code = container.querySelector<HTMLInputElement>('input[type="password"]')!
    code.value = 'test-pairing'
    expect(button('Sparuj i zapisz alerty')?.disabled).toBe(false)
    await act(async () => button('Sparuj i zapisz alerty')?.click())
    expect(permission).toHaveBeenCalledOnce()
    expect(code.value).toBe('')
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]
    expect(request?.headers).toMatchObject({ Authorization: 'Bearer test-pairing' })
    expect(JSON.parse(String(request?.body))).toEqual({
      subscription,
      alerts: [{ id: 'real-alert', symbol: 'BTC', type: 'crypto', currency: 'USD', targetPrice: 100, direction: 'above' }],
    })
    expect(useStore.getState().pendingBackgroundAlertIds).toEqual(['real-alert'])
    await act(async () => useStore.getState().checkAlerts({ BTC: 150 }, { BTC: 'USD' }))
    expect(useStore.getState().alerts[0].triggered).toBe(false)

    await act(async () => resolveSave?.(Response.json({ available: true, paired: true, publicKey, activeIds: ['real-alert'], triggeredIds: [] })))
    expect(useStore.getState().backgroundAlertIds).toEqual(['real-alert'])
    expect(useStore.getState().pendingBackgroundAlertIds).toEqual([])

    await act(async () => button('Zatrzymaj alerty w tle')?.click())
    expect(unsubscribe).not.toHaveBeenCalled()
    await act(async () => resolveStop?.(Response.json({ available: true, paired: true, publicKey, activeIds: [], triggeredIds: ['real-alert'] })))
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(useStore.getState().backgroundAlertIds).toEqual([])
    expect(useStore.getState().alerts[0]).toMatchObject({ active: false, triggered: true })
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    if (registration) Object.defineProperty(navigator, 'serviceWorker', registration)
    else Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.unstubAllGlobals()
  }
})

async function watchDeletions(answer: (method: string) => Response, verify: (methods: () => string[], bodies: () => unknown[]) => Promise<void>) {
  const original = useStore.getState()
  const alert = (id: string) => ({ id, symbol: 'BTC', targetPrice: 100, currency: 'USD', direction: 'above' as const, active: true, triggered: false, createdAt: '' })
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit): Promise<Response> => answer(init?.method ?? 'GET'))
  useStore.setState({
    watchlist: [{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' }], alerts: [alert('one'), alert('two')],
    backgroundAlertIds: [], pendingBackgroundAlertIds: [], backgroundTriggeredIds: [],
  })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map() }}><BackgroundAlerts quoteCurrencies={{}} /></SWRConfig>))
    const changes = () => fetchMock.mock.calls.filter(([, init]) => init?.method)
    await verify(() => changes().map(([, init]) => init!.method!), () => changes().map(([, init]) => init!.body && JSON.parse(String(init!.body))))
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.unstubAllGlobals()
  }
}
const keepOnly = (...ids: string[]) => act(async () => useStore.setState(state => ({ alerts: state.alerts.filter(alert => ids.includes(alert.id)) })))
const paired = (...activeIds: string[]) => Response.json({ available: true, paired: true, publicKey: 'key', activeIds, triggeredIds: [] })

it('takes an alert deleted on another device off the server, and stops with the last one', async () => {
  let active = ['one', 'two']
  await watchDeletions(method => {
    if (method === 'PUT') active = ['one']
    if (method === 'DELETE') active = []
    return paired(...active)
  }, async (methods, bodies) => {
    expect(methods()).toEqual([])
    await keepOnly('one')
    expect(methods()).toEqual(['PUT'])
    expect(bodies()).toEqual([{ alerts: [{ id: 'one', symbol: 'BTC', type: 'crypto', currency: 'USD', targetPrice: 100, direction: 'above' }] }])
    await keepOnly()
    expect(methods()).toEqual(['PUT', 'DELETE'])
    expect(useStore.getState().backgroundAlertIds).toEqual([])
  })
})

it('tries once for a change when the server fails', async () => {
  await watchDeletions(method => method === 'PUT' ? new Response(null, { status: 503 }) : paired('one', 'two'), async methods => {
    await keepOnly('one')
    await act(async () => useStore.setState(state => ({ alerts: [...state.alerts] })))
    expect(methods()).toEqual(['PUT'])
  })
})

it('leaves alone alerts that this device never had', async () => {
  await watchDeletions(() => paired('one', 'from-another-device'), async methods => {
    await act(async () => useStore.setState(state => ({ alerts: [...state.alerts] })))
    expect(methods()).toEqual([])
  })
})
