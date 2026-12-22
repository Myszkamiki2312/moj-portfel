import { beforeEach, expect, it, vi } from 'vitest'
import type { SymbolMatch } from '@/types'
import { searchAssets } from './search'

const { searchWarsaw, searchSymbols } = vi.hoisted(() => ({ searchWarsaw: vi.fn(), searchSymbols: vi.fn() }))
vi.mock('./tradingviewMarket', () => ({ searchWarsaw }))
vi.mock('./yahooSearch', () => ({ searchSymbols }))

const stock = (symbol: string, name: string): SymbolMatch => ({ symbol, name, type: 'stock' })
const symbols = async (query: string) => (await searchAssets(query)).map(item => item.symbol)
beforeEach(() => { searchWarsaw.mockReset().mockResolvedValue([]); searchSymbols.mockReset().mockResolvedValue([]) })

it('finds names typed with Polish letters', async () => {
  searchWarsaw.mockImplementation(async (query: string) => query === 'zabka' ? [stock('ZAB.WA', 'Zabka Group S.A.')] : [])
  expect(await symbols('żabka')).toEqual(['ZAB.WA'])
  await searchAssets('Śląski')
  expect(searchSymbols).toHaveBeenLastCalledWith('Slaski')
})

it('leads from a German listing of Pekao to the Warsaw one', async () => {
  searchSymbols.mockResolvedValue([stock('BP1.SG', 'Bank Polska Kasa Opieki SA')])
  searchWarsaw.mockImplementation(async (query: string) => query === 'bank polska kasa opieki' ? [stock('PEO.WA', 'Bank Polska Kasa Opieki S.A.')] : [])
  expect(await symbols('pekao')).toEqual(['PEO.WA'])
  expect(await symbols('BP1.SG')).toEqual(['PEO.WA', 'BP1.SG'])
})

it('hides foreign copies but keeps other companies', async () => {
  searchWarsaw.mockResolvedValue([stock('ALE.WA', 'Allegro.eu S.A.')])
  searchSymbols.mockResolvedValue([stock('ALEGF', 'Allegro.eu S.A.'), stock('ALGM', 'Allegro MicroSystems, Inc.')])
  expect(await symbols('allegro')).toEqual(['ALE.WA', 'ALGM'])
})

it('still answers when the Warsaw search is down', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  searchWarsaw.mockRejectedValue(new Error('down'))
  searchSymbols.mockResolvedValue([stock('AAPL', 'Apple Inc.')])
  expect(await symbols('apple')).toEqual(['AAPL'])
})
