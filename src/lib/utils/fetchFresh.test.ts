// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { fetchFresh } from './fetchFresh'

afterEach(() => vi.unstubAllGlobals())

const dated = (body: string, ageSeconds?: number) => new Response(body, {
  headers: ageSeconds === undefined ? {} : { date: new Date(Date.now() - ageSeconds * 1000).toUTCString() },
})

it('bypasses the cache when the entry is far past its lifetime', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(dated('august', 120 * 86_400)).mockResolvedValueOnce(dated('today', 0))
  vi.stubGlobal('fetch', fetchMock)

  expect(await (await fetchFresh('https://x.test', 60, { headers: { a: 'b' } })).text()).toBe('today')
  expect(fetchMock).toHaveBeenLastCalledWith('https://x.test', { headers: { a: 'b' }, cache: 'no-store' })
})

it.each([[30], [undefined]])('keeps a cached entry aged %s seconds', async age => {
  const fetchMock = vi.fn().mockResolvedValue(dated('cached', age))
  vi.stubGlobal('fetch', fetchMock)

  expect(await (await fetchFresh('https://x.test', 60)).text()).toBe('cached')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})
