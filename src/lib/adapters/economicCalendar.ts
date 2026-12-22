import type { EconomicEvent } from '@/types'
import { fetchFresh } from '@/lib/utils/fetchFresh'

const CALENDAR_URL = 'https://economic-calendar.tradingview.com/events'
const ENABLED = process.env.TRADINGVIEW_UNOFFICIAL_ENABLED !== 'false'
const COUNTRIES = ['US', 'EU', 'PL', 'GB', 'DE', 'JP', 'CN']

interface TradingViewCalendarEvent {
  id?: string | number
  title?: string
  country?: string
  actual?: string | number | null
  forecast?: string | number | null
  previous?: string | number | null
  unit?: string | null
  scale?: string | null
  importance?: number | null
  date?: string
  source?: string
  source_url?: string
}

interface TradingViewCalendarResponse {
  status?: string
  result?: TradingViewCalendarEvent[]
}

const FLAG_BY_COUNTRY: Record<string, string> = {
  US: '🇺🇸', EU: '🇪🇺', PL: '🇵🇱', GB: '🇬🇧', DE: '🇩🇪',
  JP: '🇯🇵', CN: '🇨🇳', CA: '🇨🇦', AU: '🇦🇺', CH: '🇨🇭',
}

const EVENT_TRANSLATIONS: [RegExp, string][] = [
  [/S&P Global Composite PMI Flash/gi, 'S&P Global: wstępny zbiorczy PMI'],
  [/S&P Global Services PMI Flash/gi, 'S&P Global: wstępny PMI usług'],
  [/S&P Global Manufacturing PMI Flash/gi, 'S&P Global: wstępny PMI przemysłu'],
  [/Retail Sales ex Fuel/gi, 'Sprzedaż detaliczna bez paliw'],
  [/Retail Sales/gi, 'Sprzedaż detaliczna'],
  [/Consumer Confidence/gi, 'Nastroje konsumentów'],
  [/Consumer Inflation Expectations/gi, 'Oczekiwania inflacyjne konsumentów'],
  [/Inflation Expectations/gi, 'Oczekiwania inflacyjne'],
  [/Inflation Rate/gi, 'Inflacja'],
  [/Interest Rate Decision/gi, 'Decyzja ws. stóp procentowych'],
  [/Unemployment Rate/gi, 'Stopa bezrobocia'],
  [/Unemployment Change/gi, 'Zmiana bezrobocia'],
  [/Initial Jobless Claims/gi, 'Pierwsze wnioski o zasiłek'],
  [/Industrial Production/gi, 'Produkcja przemysłowa'],
  [/Durable Goods Orders/gi, 'Zamówienia na dobra trwałe'],
  [/New Home Sales/gi, 'Sprzedaż nowych domów'],
  [/Existing Home Sales/gi, 'Sprzedaż domów na rynku wtórnym'],
  [/Business Confidence/gi, 'Nastroje biznesu'],
  [/Economic Sentiment/gi, 'Nastroje gospodarcze'],
  [/Manufacturing PMI/gi, 'PMI przemysłu'],
  [/Services PMI/gi, 'PMI usług'],
  [/Composite PMI/gi, 'Zbiorczy PMI'],
  [/GDP Growth Rate/gi, 'Wzrost PKB'],
  [/GDP/gi, 'PKB'],
  [/Fed Chair (.+) Speech/gi, 'Wystąpienie prezesa Fed: $1'],
  [/ECB (.+) Speech/gi, 'Wystąpienie EBC: $1'],
  [/\bYoY\b/g, 'r/r'],
  [/\bMoM\b/g, 'm/m'],
  [/\bQoQ\b/g, 'kw/kw'],
  [/\bFinal\b/gi, 'finalny'],
  [/\bPrel\b/gi, 'wstępny'],
]

function translateEventTitle(title: string): string {
  return EVENT_TRANSLATIONS.reduce(
    (translated, [pattern, replacement]) => translated.replace(pattern, replacement),
    title
  )
}

function warsawDateParts(date: Date): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''

  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    time: `${value('hour')}:${value('minute')}`,
  }
}

function warsawMidnight(utcDay: Date): number {
  // UTC midnight is after the local midnight and before Warsaw's DST change.
  const [hours, minutes] = warsawDateParts(utcDay).time.split(':').map(Number)
  return utcDay.getTime() - (hours * 60 + minutes) * 60_000
}

function formatValue(
  value: string | number | null | undefined,
  unit?: string | null,
  scale?: string | null
): string | undefined {
  if (value == null || value === '') return undefined
  const display = typeof value === 'number'
    ? value.toLocaleString('pl-PL', { maximumFractionDigits: 4 })
    : value
  const magnitude = scale ?? ''

  if (!unit) return `${display}${magnitude}`
  if (unit === '%') return `${display}%`
  if (/^[€$£¥]$/.test(unit)) return `${unit}${display}${magnitude}`
  return `${display}${magnitude} ${unit}`
}

function mapImportance(importance?: number | null): EconomicEvent['importance'] {
  if ((importance ?? -1) >= 1) return 'high'
  if (importance === 0) return 'medium'
  return 'low'
}

function parseEvent(event: TradingViewCalendarEvent): EconomicEvent | null {
  if (!event.title || !event.country || !event.date) return null
  const timestamp = new Date(event.date)
  if (Number.isNaN(timestamp.getTime())) return null
  const local = warsawDateParts(timestamp)

  return {
    id: `tv-${event.id ?? `${event.country}-${event.date}-${event.title}`}`,
    date: local.date,
    time: local.time,
    country: event.country,
    flag: FLAG_BY_COUNTRY[event.country] ?? '🌐',
    event: translateEventTitle(event.title),
    importance: mapImportance(event.importance),
    actual: formatValue(event.actual, event.unit, event.scale),
    forecast: formatValue(event.forecast, event.unit, event.scale),
    previous: formatValue(event.previous, event.unit, event.scale),
    source: `TradingView Economic Calendar — nieoficjalne${event.source ? ` · ${event.source}` : ''}`,
    sourceUrl: event.source_url || 'https://www.tradingview.com/economic-calendar/',
    quality: 'delayed',
  }
}

export async function fetchEconomicCalendar(days = 7): Promise<EconomicEvent[]> {
  if (!ENABLED) return []

  const todayInWarsaw = warsawDateParts(new Date()).date
  const firstDay = new Date(`${todayInWarsaw}T00:00:00Z`)
  const dayAfterLast = new Date(firstDay)
  dayAfterLast.setUTCDate(dayAfterLast.getUTCDate() + Math.max(1, Math.min(days, 14)) + 1)
  const from = new Date(warsawMidnight(firstDay))
  const to = new Date(warsawMidnight(dayAfterLast) - 1)

  const url = new URL(CALENDAR_URL)
  url.searchParams.set('from', from.toISOString())
  url.searchParams.set('to', to.toISOString())
  url.searchParams.set('countries', COUNTRIES.join(','))

  const response = await fetchFresh(url, 900, {
    headers: {
      Origin: 'https://www.tradingview.com',
      Referer: 'https://www.tradingview.com/economic-calendar/',
      'User-Agent': 'Mozilla/5.0 Bloomberg-Dashboard/1.0',
    },
    signal: AbortSignal.timeout(9000),
  })

  if (!response.ok) throw new Error(`TradingView calendar ${response.status}`)
  const json = await response.json() as TradingViewCalendarResponse
  if (json.status !== 'ok' || !Array.isArray(json.result)) {
    throw new Error('TradingView calendar: unexpected response format')
  }

  const parsed = json.result
    .map(parseEvent)
    .filter((event): event is EconomicEvent => event !== null)
  const byDay = parsed.reduce((groups, event) => {
    const day = groups.get(event.date) ?? []
    day.push(event)
    groups.set(event.date, day)
    return groups
  }, new Map<string, EconomicEvent[]>())
  const importanceScore = { high: 3, medium: 2, low: 1 }

  return [...byDay.values()]
    .flatMap(dayEvents => [...dayEvents]
      .sort((a, b) => {
        const scoreDiff = importanceScore[b.importance] - importanceScore[a.importance]
        if (scoreDiff !== 0) return scoreDiff
        if (a.country === 'PL' && b.country !== 'PL') return -1
        if (b.country === 'PL' && a.country !== 'PL') return 1
        return a.time.localeCompare(b.time)
      })
      .slice(0, 18))
    .sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`))
    .slice(0, 120)
}
