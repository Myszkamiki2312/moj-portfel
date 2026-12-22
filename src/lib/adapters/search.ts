import type { SymbolMatch } from '@/types'
import { plainName, withoutAccents } from '@/lib/utils/companyName'
import { searchWarsaw } from './tradingviewMarket'
import { searchSymbols } from './yahooSearch'

/** Companies that people still look for under their previous name. */
const RENAMED: Record<string, string> = { ccc: 'modivo', santander: 'erste bank polska' }

const warsaw = (query: string) => searchWarsaw(query).catch(err => {
  console.error('Warsaw search error:', err)
  return [] as SymbolMatch[]
})

/** Warsaw listings first, then the world without foreign copies of the same Polish companies. */
export async function searchAssets(input: string): Promise<SymbolMatch[]> {
  const query = withoutAccents(input)
  const [direct, world] = await Promise.all([warsaw(RENAMED[query.toLowerCase()] ?? query), searchSymbols(query)])

  // Yahoo knows short names such as "Pekao", but may offer only a German listing. Its full name leads back to Warsaw.
  const foreign = world.find(item => item.type === 'stock' && !item.symbol.endsWith('.WA'))
  const polish = direct.length || !foreign ? direct
    : (await warsaw(plainName(foreign.name))).filter(item => plainName(item.name) === plainName(foreign.name))

  const symbols = new Set(polish.map(item => item.symbol))
  const names = new Set(polish.map(item => plainName(item.name)))
  return [...polish, ...world.filter(item =>
    !symbols.has(item.symbol) && (item.symbol === query.toUpperCase() || !names.has(plainName(item.name))))]
}
