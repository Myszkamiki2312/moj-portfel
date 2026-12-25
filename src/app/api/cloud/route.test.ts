// @vitest-environment node
import { BlobPreconditionFailedError } from '@vercel/blob'
import { NextRequest } from 'next/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { DELETE, GET, PUT } from './route'

const mocks = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), del: vi.fn() }))
vi.mock('@vercel/blob', async importOriginal => ({ ...await importOriginal<typeof import('@vercel/blob')>(), ...mocks }))

const owner = 'a'.repeat(64)
let stored: { json: string; etag: string } | undefined

function call(method: string, id = owner, body?: object) {
  return new NextRequest('https://portfel.example/api/cloud', {
    method, headers: { authorization: `Bearer ${id}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  })
}

beforeEach(async () => {
  // The route remembers the owner between tests; an hour later it reads again and finds nothing.
  stored = undefined
  mocks.get.mockReset().mockResolvedValue(null)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 })
  await GET(call('GET'))
  vi.useRealTimers()
  mocks.get.mockReset().mockImplementation(async () => stored ? { statusCode: 200, stream: new Response(stored.json).body, blob: { etag: `W/${stored.etag}` } } : null)
  mocks.put.mockReset().mockImplementation(async (_path: string, json: string, options: { ifMatch?: string }) => {
    if (options.ifMatch !== stored?.etag) throw new BlobPreconditionFailedError()
    stored = { json, etag: `v${mocks.put.mock.calls.length}` }
    return { etag: stored.etag }
  })
  mocks.del.mockReset().mockImplementation(async () => { stored = undefined })
})

it('gives the cloud to the first code and turns other codes away', async () => {
  expect(await (await GET(call('GET'))).json()).toEqual({ data: null })
  expect(await (await PUT(call('PUT', owner, { data: 'aXY=.ZGF0YQ==' }))).json()).toEqual({ version: 'v1' })
  expect(stored?.json).not.toContain(owner)
  expect(await (await GET(call('GET'))).json()).toEqual({ data: 'aXY=.ZGF0YQ==', version: 'v1' })

  expect((await PUT(call('PUT', owner, { data: 'aXY=.ZGF0YQ==', version: 'v1' }))).status).toBe(200)

  const stranger = 'b'.repeat(64)
  expect((await GET(call('GET', stranger))).status).toBe(403)
  expect((await PUT(call('PUT', stranger, { data: 'aXY=.ZGF0YQ==', version: 'v2' }))).status).toBe(403)
  expect((await DELETE(call('DELETE', stranger))).status).toBe(403)
  expect((await DELETE(call('DELETE'))).status).toBe(200)
  expect(stored).toBeUndefined()
})

it('never overwrites a version the device has not seen', async () => {
  await PUT(call('PUT', owner, { data: 'aXY=.b25l' }))
  expect((await PUT(call('PUT', owner, { data: 'aXY=.dHdv' }))).status).toBe(409)
  mocks.put.mockRejectedValueOnce(new BlobPreconditionFailedError())
  expect((await PUT(call('PUT', owner, { data: 'aXY=.dHdv', version: 'v1' }))).status).toBe(409)
  expect(stored?.json).toContain('b25l')
})

it('rejects a missing id, plain text and storage failures', async () => {
  expect((await GET(call('GET', 'short'))).status).toBe(401)
  expect((await PUT(call('PUT', owner, { data: '{"watchlist":[]}' }))).status).toBe(400)
  expect(mocks.put).not.toHaveBeenCalled()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  mocks.get.mockRejectedValue(new Error('down'))
  expect((await GET(call('GET'))).status).toBe(503)
})

it('turns strangers away without a read, but never lets anyone in from memory', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    const stranger = 'b'.repeat(64)
    await PUT(call('PUT', owner, { data: 'aXY=.ZGF0YQ==' }))
    mocks.get.mockClear()
    for (let i = 0; i < 5; i++) expect((await GET(call('GET', stranger))).status).toBe(403)
    expect(mocks.get).not.toHaveBeenCalled()
    expect((await GET(call('GET'))).status).toBe(200)
    expect(mocks.get).toHaveBeenCalledTimes(1)

    // The storage decides again after ten minutes, also when the owner changed.
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1)
    stored = { json: stored!.json.replace(/"owner":"[0-9a-f]+"/, '"owner":"other"'), etag: 'v9' }
    expect((await GET(call('GET'))).status).toBe(403)
    expect(mocks.get).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it('does not remember an empty cloud and forgets the owner after deletion', async () => {
  const next = 'b'.repeat(64)
  await GET(call('GET'))
  expect(await (await GET(call('GET', next))).json()).toEqual({ data: null })
  await PUT(call('PUT', owner, { data: 'aXY=.ZGF0YQ==' }))
  await DELETE(call('DELETE'))
  expect((await PUT(call('PUT', next, { data: 'aXY=.ZGF0YQ==' }))).status).toBe(200)
})
