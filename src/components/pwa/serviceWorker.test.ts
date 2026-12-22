// @vitest-environment node
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'

const origin = 'https://dashboard.example'
const source = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8')

interface WorkerEvent {
  request?: { url: string; method: string; mode: string }
  respondWith?: (response: Promise<Response>) => void
  waitUntil: (work: Promise<unknown>) => void
  data?: { json: () => unknown }
  notification?: { close: () => void }
}

function setupWorker() {
  const listeners = new Map<string, (event: WorkerEvent) => void>()
  const stores = new Map<string, Map<string, Response>>()
  const fetch = vi.fn()
  const showNotification = vi.fn()
  const openWindow = vi.fn()
  const keyOf = (request: string | { url: string }) =>
    new URL(typeof request === 'string' ? request : request.url, origin).href

  runInNewContext(source, {
    URL,
    Response,
    fetch,
    self: {
      location: { origin },
      addEventListener: (type: string, handler: (event: WorkerEvent) => void) => listeners.set(type, handler),
      clients: { claim: vi.fn(), openWindow },
      registration: { showNotification },
      skipWaiting: vi.fn(),
    },
    caches: {
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (request: { url: string }) => {
        for (const store of stores.values()) {
          const hit = store.get(keyOf(request))
          if (hit) return hit.clone()
        }
      },
      open: async (name: string) => {
        const store = stores.get(name) ?? new Map<string, Response>()
        stores.set(name, store)
        return {
          match: async (request: string | { url: string }) => store.get(keyOf(request))?.clone(),
          put: async (request: string | { url: string }, response: Response) => store.set(keyOf(request), response),
        }
      },
    },
  })

  return {
    fetch,
    stores,
    showNotification,
    openWindow,
    async request(path: string, mode = 'same-origin'): Promise<Response> {
      let response: Promise<Response> | undefined
      const work: Promise<unknown>[] = []
      listeners.get('fetch')?.({
        request: { url: keyOf(path), method: 'GET', mode },
        respondWith: result => { response = result },
        waitUntil: promise => { work.push(promise) },
      })
      if (!response) throw new Error(`Worker did not handle ${path}`)
      const result = await response
      await Promise.all(work)
      return result
    },
    async lifecycle(type: 'install' | 'activate') {
      const work: Promise<unknown>[] = []
      listeners.get(type)?.({ waitUntil: promise => { work.push(promise) } })
      await Promise.all(work)
    },
    async notification(type: 'push' | 'notificationclick', data?: { json: () => unknown }) {
      const work: Promise<unknown>[] = []
      const close = vi.fn()
      listeners.get(type)?.({ notification: { close }, data, waitUntil: promise => { work.push(promise) } })
      await Promise.all(work)
      return close
    },
  }
}

it('retries a Next asset after a 404 and caches the successful response', async () => {
  const worker = setupWorker()
  worker.fetch
    .mockResolvedValueOnce(new Response('Missing', { status: 404 }))
    .mockResolvedValueOnce(new Response('Script'))
  const path = '/_next/static/chunk.js'

  expect((await worker.request(path)).status).toBe(404)
  expect(await (await worker.request(path)).text()).toBe('Script')
  expect(await (await worker.request(path)).text()).toBe('Script')
  expect(worker.fetch).toHaveBeenCalledTimes(2)
})

it('preserves the last good shell through a 503 and offline navigation', async () => {
  const worker = setupWorker()
  worker.fetch
    .mockResolvedValueOnce(new Response('Working dashboard'))
    .mockResolvedValueOnce(new Response('Unavailable', { status: 503 }))
    .mockRejectedValueOnce(new TypeError('Offline'))

  expect(await (await worker.request('/', 'navigate')).text()).toBe('Working dashboard')
  const outage = await worker.request('/', 'navigate')
  const offline = await worker.request('/', 'navigate')

  expect(await offline.text()).toBe('Working dashboard')
  expect(await outage.text()).toBe('Working dashboard')
})

it.each([
  { headers: { 'cache-control': 'public, no-store' } },
  { headers: { 'cache-control': 'no-cache' } },
  { headers: { vary: '*' } },
  { status: 206 },
])('does not store an uncacheable asset response (%j)', async init => {
  const worker = setupWorker()
  worker.fetch
    .mockResolvedValueOnce(new Response('Uncacheable', init as ResponseInit))
    .mockResolvedValueOnce(new Response('Fresh'))
  const path = '/_next/static/chunk.js'

  expect(await (await worker.request(path)).text()).toBe('Uncacheable')
  expect(await (await worker.request(path)).text()).toBe('Fresh')
})

it('precaches the homepage for the first offline navigation while honoring no-store assets', async () => {
  const worker = setupWorker()
  worker.fetch.mockImplementation(async (path: string) => new Response(path === '/' ? 'Working dashboard' : 'Asset', {
    headers: path === '/icon.svg' ? { 'cache-control': 'no-store' } : undefined,
  }))

  await worker.lifecycle('install')
  expect([...worker.stores.values()][0].has(`${origin}/icon.svg`)).toBe(false)
  worker.fetch.mockRejectedValueOnce(new TypeError('Offline'))
  expect(await (await worker.request('/', 'navigate')).text()).toBe('Working dashboard')
})

it('drops the old shell cache and leaves unrelated application caches intact', async () => {
  const worker = setupWorker()
  const path = '/_next/static/chunk.js'
  worker.stores.set('bloomberg-dashboard-shell-v1', new Map([[`${origin}${path}`, new Response('Poisoned', { status: 404 })]]))
  worker.stores.set('another-cache', new Map())
  worker.fetch.mockResolvedValueOnce(new Response('Fresh'))

  await worker.lifecycle('activate')

  expect(worker.stores.has('bloomberg-dashboard-shell-v1')).toBe(false)
  expect(worker.stores.has('another-cache')).toBe(true)
  expect(await (await worker.request(path)).text()).toBe('Fresh')
})

it('shows a delivered alert and opens only the dashboard when it is tapped', async () => {
  const worker = setupWorker()
  await worker.notification('push', { json: () => ({ title: 'Alert BTC', body: 'Cena osiągnęła próg', tag: 'btc-id', url: 'https://other.example/' }) })
  expect(worker.showNotification).toHaveBeenCalledWith('Alert BTC', { body: 'Cena osiągnęła próg', tag: 'btc-id', icon: '/icon-192.png' })
  const close = await worker.notification('notificationclick')
  expect(close).toHaveBeenCalledOnce()
  expect(worker.openWindow).toHaveBeenCalledWith('/')
})

it('uses a neutral visible notification for a malformed payload', async () => {
  const worker = setupWorker()
  await worker.notification('push', { json: () => { throw new Error('Bad payload') } })
  expect(worker.showNotification).toHaveBeenCalledWith('Terminal Rynkowy', {
    body: 'Otwórz dashboard, aby sprawdzić alerty cenowe.',
    icon: '/icon-192.png',
  })
})
