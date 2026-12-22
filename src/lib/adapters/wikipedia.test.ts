import { afterEach, expect, it, vi } from 'vitest'
import { plainName, polishName } from '@/lib/utils/companyName'
import { describeAsset } from './wikipedia'

afterEach(() => vi.unstubAllGlobals())

function stubApis(row: unknown[], search: (query: string) => string[], entities: Record<string, unknown>) {
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input))
    if (url.hostname.startsWith('scanner')) return Response.json({ data: [{ s: 'GPW:MIL', d: row }] })
    if (url.searchParams.get('action') === 'query') return Response.json({ query: { search: search(url.searchParams.get('srsearch')!).map(title => ({ title })) } })
    if (url.searchParams.get('action') === 'wbgetentities') return Response.json({ entities })
    return Response.json({ type: 'standard', extract: `Opis z ${url.hostname}` })
  })
  vi.stubGlobal('fetch', fetchMock)
}

it('reduces company names to their distinctive words', () => {
  expect(plainName('Bank Millennium S.A.')).toBe('bank millennium')
  expect(plainName('Taiwan Semiconductor Manufacturing Co., Ltd. Sponsored ADR')).toBe('taiwan semiconductor manufacturing')
  expect(plainName('Żabka Group Spółka Akcyjna')).toBe('zabka')
})

it('prefers the Polish article of the company with the same ISIN', async () => {
  stubApis(['PLBIG0000016', 'Bank Millennium SA'], query => query.includes('P946') ? ['Q1'] : [], { Q1: { sitelinks: { plwiki: { title: 'Bank Millennium' }, enwiki: { title: 'Bank Millennium' } } } })
  expect(await describeAsset('MIL.WA', 'stock')).toEqual({ text: 'Opis z pl.wikipedia.org', language: 'pl', url: 'https://pl.wikipedia.org/wiki/Bank_Millennium' })
})

it('accepts a match by name only when the whole name agrees', async () => {
  const entity = (label: string) => ({ Q2: { labels: { en: { value: label } }, sitelinks: { enwiki: { title: label } } } })
  stubApis([null, 'Bank Millennium SA'], () => ['Q2'], entity('Millennium BCP'))
  expect(await describeAsset('MIL.WA', 'stock')).toBeNull()
  stubApis([null, 'Bank Millennium SA'], () => ['Q2'], entity('Bank Millennium'))
  expect(await describeAsset('MIL.WA', 'stock')).toMatchObject({ language: 'en' })
})

it('gives Polish letters back to company names', () => {
  expect(polishName('ORLEN Spolka Akcyjna')).toBe('ORLEN S.A.')
  expect(polishName('Lubelski Wegiel BOGDANKA SA')).toBe('Lubelski Węgiel BOGDANKA SA')
  expect(polishName('Apple Inc.')).toBe('Apple Inc.')
})
