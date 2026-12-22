// @vitest-environment node
import { createECDH } from 'node:crypto'
import { NextRequest } from 'next/server'
import { BlobPreconditionFailedError } from '@vercel/blob'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssetPrice } from '@/types'
import { OWNER_COOKIE } from '@/lib/backgroundAlerts/settings'
import { DELETE, GET, PUT } from './route'
import { POST as check } from './check/route'

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), getPrices: vi.fn(), sendNotification: vi.fn() }))
vi.mock('@vercel/blob', async importOriginal => ({ ...await importOriginal<typeof import('@vercel/blob')>(), get: mocks.get, put: mocks.put }))
vi.mock('@/lib/adapters', () => ({ getPrices: mocks.getPrices }))
vi.mock('web-push', () => ({ default: { sendNotification: mocks.sendNotification } }))

const now = new Date('2026-12-04T14:00:00Z')
const ownerToken = 'test-owner-token'
const cronSecret = 'test-cron-secret'
const url = 'https://dashboard.example/api/background-alerts'
const authorization = { authorization: `Bearer ${ownerToken}` }
const ec = createECDH('prime256v1')
ec.generateKeys()
const subscription = {
  endpoint: 'https://web.push.apple.com/push/example',
  keys: { p256dh: ec.getPublicKey().toString('base64url'), auth: Buffer.alloc(16, 5).toString('base64url') },
}
const alert = { id: 'alert-aapl', symbol: 'AAPL', type: 'stock', currency: 'USD', direction: 'above', targetPrice: 100 } as const
let stored: { etag: string; json: string } | undefined
let conflicts: number
let etag: number

function request(method = 'GET', headers?: HeadersInit, body?: unknown) {
  const initHeaders = new Headers(headers)
  if (body !== undefined) initHeaders.set('content-type', 'application/json')
  return new NextRequest(url, { method, headers: initHeaders, body: body === undefined ? undefined : JSON.stringify(body) })
}

function run(secret = cronSecret) {
  return check(new Request(`${url}/check`, { method: 'POST', headers: { authorization: `Bearer ${secret}` } }))
}

function price(symbol: string, patch: Partial<AssetPrice> = {}): AssetPrice {
  return {
    symbol, type: 'stock', name: symbol, currency: 'USD', price: 105, change24h: 0, changePercent24h: 0,
    marketCap: 0, turnover24h: 0, lastUpdated: now.toISOString(), quality: 'delayed', ...patch,
  }
}

async function pair(alerts: unknown[] = [alert]) {
  const response = await PUT(request('PUT', authorization, { subscription, alerts }))
  const cookie = response.cookies.get(OWNER_COOKIE)?.value
  expect(response.status).toBe(200)
  expect(cookie).toBeTruthy()
  return { response, credentials: { cookie: `${OWNER_COOKIE}=${cookie}` } }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'test-blob-access')
  vi.stubEnv('BACKGROUND_ALERTS_OWNER_TOKEN', ownerToken)
  vi.stubEnv('BACKGROUND_ALERTS_CRON_SECRET', cronSecret)
  vi.stubEnv('BACKGROUND_ALERTS_VAPID_PUBLIC_KEY', 'test-public-key')
  vi.stubEnv('BACKGROUND_ALERTS_VAPID_PRIVATE_KEY', 'test-private-key')
  vi.stubEnv('BACKGROUND_ALERTS_VAPID_SUBJECT', 'https://dashboard.example')
  stored = undefined
  etag = 0
  conflicts = 0
  vi.resetAllMocks()
  mocks.get.mockImplementation(async (_path, options) => {
    expect(options).toMatchObject({ access: 'private', useCache: false })
    return stored ? {
      statusCode: 200,
      blob: { etag: stored.etag },
      stream: new Response(stored.json).body,
    } : null
  })
  mocks.put.mockImplementation(async (_path, json, options) => {
    expect(options.access).toBe('private')
    if (stored?.etag !== options.ifMatch || Boolean(stored) !== options.allowOverwrite) {
      conflicts++
      throw new BlobPreconditionFailedError()
    }
    stored = { etag: String(++etag), json }
  })
  mocks.getPrices.mockResolvedValue([price(alert.symbol)])
  mocks.sendNotification.mockResolvedValue({ statusCode: 201 })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('background alerts settings', () => {
  it('only exposes availability and the public key without an authenticated cookie', async () => {
    const response = await GET(request('GET', authorization))
    expect(await response.json()).toEqual({ available: true, publicKey: 'test-public-key' })
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(mocks.get).not.toHaveBeenCalled()
    vi.stubEnv('BACKGROUND_ALERTS_CRON_SECRET', '')
    expect(await (await GET(request())).json()).toEqual({ available: false })
  })

  it('pairs with an HttpOnly derived cookie and keeps triggered IDs when stopped', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { response, credentials } = await pair()
    const setCookie = response.headers.get('set-cookie')!
    expect(setCookie).toMatch(/HttpOnly/i)
    expect(setCookie).toMatch(/SameSite=Strict/i)
    expect(setCookie).toMatch(/Secure/i)
    expect(setCookie).not.toContain(ownerToken)
    expect(await response.json()).toMatchObject({ paired: true, activeIds: [alert.id], triggeredIds: [] })

    await run()
    const stopped = await DELETE(request('DELETE', credentials))
    expect(await stopped.json()).toMatchObject({ paired: true, activeIds: [], triggeredIds: [alert.id] })
    expect(JSON.parse(stored!.json)).not.toHaveProperty('subscription')
    expect(await (await GET(request('GET', credentials))).json()).toMatchObject({ paired: true, triggeredIds: [alert.id] })
    await PUT(request('PUT', credentials, { subscription, alerts: [alert] }))
    await run()
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1)
  })

  it('rejects unauthorized writes, the owner secret at the check endpoint and cross-origin cookie writes', async () => {
    expect((await PUT(request('PUT', undefined, { subscription, alerts: [alert] }))).status).toBe(401)
    expect((await run(ownerToken)).status).toBe(401)
    expect(mocks.get).not.toHaveBeenCalled()
    const { credentials } = await pair()
    const headers = { ...credentials, origin: 'https://other.example' }
    expect((await DELETE(request('DELETE', headers))).status).toBe(401)
  })

  it.each([
    'https://web.push.apple.com.other.example/x',
    'https://push.apple.com:444/x',
    'https://user@web.push.apple.com/x',
    'http://web.push.apple.com/x',
    'https://127.0.0.1/x',
  ])('does not store an invalid push destination %s', async endpoint => {
    const response = await PUT(request('PUT', authorization, { subscription: { ...subscription, endpoint }, alerts: [] }))
    expect(response.status).toBe(400)
    expect(mocks.put).not.toHaveBeenCalled()
  })

  it('validates keys, array size and body size before accessing storage', async () => {
    const malformed = PUT(request('PUT', authorization, {
      subscription: { ...subscription, keys: { ...subscription.keys, p256dh: Buffer.alloc(65, 4).toString('base64url') } },
      alerts: [alert],
    }))
    expect((await malformed).status).toBe(400)
    expect((await PUT(request('PUT', authorization, { subscription, alerts: Array.from({ length: 51 }, (_, i) => ({ ...alert, id: `alert-${i}` })) }))).status).toBe(400)
    expect((await PUT(request('PUT', authorization, { subscription, alerts: [], extra: 's'.repeat(33_000) }))).status).toBe(400)
    expect(mocks.put).not.toHaveBeenCalled()
  })
})

describe('background alert checks', () => {
  it('only reads storage once and skips writes when no threshold matches', async () => {
    await pair()
    mocks.get.mockClear()
    mocks.put.mockClear()
    mocks.getPrices.mockResolvedValue([price(alert.symbol, { price: 99 })])

    expect(await (await run()).json()).toEqual({ checked: 1, triggered: 0, deliveryError: false })
    expect(mocks.get).toHaveBeenCalledTimes(1)
    expect(mocks.put).not.toHaveBeenCalled()
    expect(mocks.sendNotification).not.toHaveBeenCalled()
  })

  it('only fires on matching, positive, recent market quotes and persists the claim before sending', async () => {
    const cases = [
      alert,
      { ...alert, id: 'demo', symbol: 'DEMO' },
      { ...alert, id: 'old', symbol: 'OLD' },
      { ...alert, id: 'wrong', symbol: 'WRONG' },
      { ...alert, id: 'zero', symbol: 'ZERO' },
      { ...alert, id: 'below', symbol: 'BELOW', direction: 'below' },
      { ...alert, id: 'future', symbol: 'FUTURE' },
    ]
    await pair(cases)
    mocks.getPrices.mockResolvedValue([
      price('AAPL', { price: 100 }),
      price('DEMO', { quality: 'demo' }),
      price('OLD', { lastUpdated: '2026-12-04T13:44:59Z' }),
      price('WRONG', { currency: 'GBP' }),
      price('ZERO', { price: 0 }),
      price('BELOW', { price: 99 }),
      price('FUTURE', { lastUpdated: '2026-12-04T14:00:01Z' }),
    ])
    mocks.sendNotification.mockImplementation(async (_subscription, json) => {
      expect(JSON.parse(stored!.json).firedIds).toEqual([alert.id, 'below'])
      expect(JSON.parse(json)).toMatchObject({ url: '/', title: expect.stringContaining('Alert cenowy') })
      return { statusCode: 201 }
    })
    expect(await (await run()).json()).toEqual({ checked: cases.length, triggered: 2, deliveryError: false })
    expect(mocks.sendNotification).toHaveBeenCalledTimes(2)
    expect(JSON.parse(stored!.json).pendingDeliveryIds).toEqual([])
  })

  it('claims a qualifying alert only once when two invocations overlap', async () => {
    await pair()
    let seen = 0
    let unblock!: () => void
    const both = new Promise<void>(resolve => { unblock = resolve })
    mocks.getPrices.mockImplementation(async () => {
      if (++seen === 2) unblock()
      await both
      return [price(alert.symbol)]
    })

    const results = await Promise.all([run(), run()])
    expect(results.every(result => result.ok)).toBe(true)
    expect(conflicts).toBeGreaterThan(0)
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1)
    expect(JSON.parse(stored!.json).firedIds).toEqual([alert.id])
  })

  it('does not deliver if monitoring is stopped while the price request is pending', async () => {
    const { credentials } = await pair()
    let start!: () => void
    let returnPrices!: (quotes: AssetPrice[]) => void
    const requesting = new Promise<void>(resolve => { start = resolve })
    mocks.getPrices.mockImplementation(() => new Promise<AssetPrice[]>(resolve => {
      returnPrices = resolve
      start()
    }))

    const checking = run()
    await requesting
    expect((await DELETE(request('DELETE', credentials))).status).toBe(200)
    returnPrices([price(alert.symbol)])
    expect(await (await checking).json()).toMatchObject({ triggered: 0 })
    expect(mocks.sendNotification).not.toHaveBeenCalled()
    expect(JSON.parse(stored!.json).firedIds).toEqual([])
  })

  it('reports an ambiguous push failure, preserves the claim and never exposes provider errors', async () => {
    const { credentials } = await pair()
    mocks.sendNotification.mockRejectedValue(new Error('Provider request may have been accepted: secret-details'))
    expect(await (await run()).json()).toMatchObject({ triggered: 1, deliveryError: true })
    await run()
    expect(mocks.sendNotification).toHaveBeenCalledTimes(1)
    const response = await GET(request('GET', credentials))
    const body = await response.text()
    expect(body).not.toContain('secret-details')
    expect(body).not.toContain(subscription.endpoint)
    expect(JSON.parse(body)).toMatchObject({ triggeredIds: [alert.id], deliveryError: true })
  })
})
