import type { AssetDescription } from '@/types'
import { plainName } from '@/lib/utils/companyName'
import { fetchFresh } from '@/lib/utils/fetchFresh'
import { candidatesFor, scannerRows } from './tradingview'

const WIKIDATA = 'https://www.wikidata.org/w/api.php?format=json&'
const WEEK = 604_800
const CRYPTOCURRENCY = 'Q13479982'

async function wikiJson<T>(url: string): Promise<T> {
  const response = await fetchFresh(url, WEEK, {
    headers: { 'User-Agent': 'MarketDashboard/1.0' },
    signal: AbortSignal.timeout(6000),
  })
  if (!response.ok) throw new Error(`Wikipedia ${response.status}`)
  return response.json()
}

interface Entity {
  labels?: Record<string, { value: string }>
  aliases?: Record<string, { value: string }[]>
  sitelinks?: Partial<Record<'plwiki' | 'enwiki', { title: string }>>
}

async function findEntities(query: string): Promise<Entity[]> {
  const found = await wikiJson<{ query?: { search?: { title: string }[] } }>(
    `${WIKIDATA}action=query&list=search&srlimit=5&srsearch=${encodeURIComponent(query)}`)
  const ids = (found.query?.search ?? []).map(item => item.title)
  if (!ids.length) return []
  const { entities = {} } = await wikiJson<{ entities?: Record<string, Entity> }>(
    `${WIKIDATA}action=wbgetentities&ids=${ids.join('|')}&props=sitelinks|labels|aliases&languages=pl|en&sitefilter=plwiki|enwiki`)
  return ids.flatMap(id => entities[id] ?? [])
}

/** An encyclopedia introduction for a company or coin; null when no article certainly describes it. */
export async function describeAsset(symbol: string, type: 'stock' | 'crypto'): Promise<AssetDescription | null> {
  const tickers = candidatesFor(symbol, type)
  const rows = await scannerRows('global', { symbols: { tickers }, columns: ['isin', 'description'] })
  const row = tickers.map(ticker => rows.find(candidate => candidate.s === ticker)).find(Boolean)
  if (!row) return null
  const [isin, description] = row.d
  const name = plainName(String(description ?? '').split(' / ')[0])

  // The security number identifies a company beyond doubt. Otherwise only an equal name counts.
  let entity = type === 'stock' && typeof isin === 'string' && isin ? (await findEntities(`haswbstatement:P946=${isin}`))[0] : undefined
  if (!entity && name) {
    entity = (await findEntities(`${name} haswbstatement:${type === 'crypto' ? `P31=${CRYPTOCURRENCY}` : 'P414'}`))
      .find(({ labels = {}, aliases = {} }) =>
        [...Object.values(labels), ...Object.values(aliases).flat()].some(label => plainName(label.value) === name))
  }

  const language = entity?.sitelinks?.plwiki ? 'pl' : 'en'
  const title = entity?.sitelinks?.[`${language}wiki`]?.title
  if (!title) return null
  const page = `https://${language}.wikipedia.org`
  const summary = await wikiJson<{ type?: string; extract?: string }>(`${page}/api/rest_v1/page/summary/${encodeURIComponent(title)}`)
  if (summary.type !== 'standard' || !summary.extract) return null
  return { text: summary.extract, language, url: `${page}/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}` }
}
