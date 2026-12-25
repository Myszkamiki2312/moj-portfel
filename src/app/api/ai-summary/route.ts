import { unstable_cache } from 'next/cache'
import { NextResponse } from 'next/server'
import { getMockAISummary } from '@/lib/adapters/mock'
import { getPrices } from '@/lib/adapters'
import { isSectorQuote, SECTOR_SYMBOLS, sectorPerformance } from '@/lib/utils/sectors'
import type { AssetPrice, MarketSummary } from '@/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type SummaryText = Omit<MarketSummary, 'sectors'>

const SUMMARY_SYMBOLS = [
  { symbol: 'BTC', type: 'crypto' as const },
  { symbol: 'ETH', type: 'crypto' as const },
  { symbol: 'SOL', type: 'crypto' as const },
  { symbol: 'AAPL', type: 'stock' as const },
  { symbol: 'NVDA', type: 'stock' as const },
  { symbol: 'MSFT', type: 'stock' as const },
]

function buildPrompt(prices: AssetPrice[]): string {
  const date = new Date().toLocaleDateString('pl-PL', { day: '2-digit', month: 'long', year: 'numeric' })
  const snapshot = prices.map(({ symbol, price, changePercent24h, source, quality, lastUpdated }) => ({
    symbol,
    price,
    changePercent24h,
    source,
    quality,
    lastUpdated,
  }))
  return (
    `Jesteś analitykiem rynku finansowego. Data: ${date}. ` +
    `Dostępny snapshot notowań: ${JSON.stringify(snapshot)}. ` +
    'To stała lista wybranych aktywów, a nie cały rynek ani aktywa obserwowane przez czytelnika; tak ją opisuj. ' +
    'Napisz krótkie podsumowanie nastrojów rynkowych po polsku wyłącznie na podstawie tego snapshotu. ' +
    'Nie podawaj poziomów, wydarzeń, prognoz ani faktów, których nie ma w danych wejściowych. ' +
    'Jeżeli danych jest za mało, powiedz to wprost. ' +
    'Odpowiedz WYŁĄCZNIE jako obiekt JSON (bez markdown, bez komentarzy): ' +
    '{"sentiment":"bullish","sentimentScore":63,"summary":"2-3 zdania po polsku.",' +
    '"keyPoints":["punkt 1","punkt 2","punkt 3"]}. ' +
    'sentiment: bullish/bearish/neutral. sentimentScore: liczba 0-100. '
  )
}

async function loadPriceSnapshot(): Promise<AssetPrice[]> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      getPrices([...SUMMARY_SYMBOLS, ...SECTOR_SYMBOLS]),
      new Promise<AssetPrice[]>(resolve => {
        timeout = setTimeout(() => resolve([]), 4500)
      }),
    ])
  } catch {
    return []
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

// At most 72 summaries a day: Groq may allow only 100 requests a day for this model.
const SUMMARY_SECONDS = 1200
const MAX_AGE_SECONDS = 2400

/** Groq (free) first, then Anthropic and OpenAI. Throws when none of them answers, so a failure is never cached. */
async function generateSummary(prices: AssetPrice[]): Promise<SummaryText> {
  const providers = [
    { name: 'Groq', key: process.env.GROQ_API_KEY, summarize: fetchGroqSummary },
    { name: 'Anthropic', key: process.env.ANTHROPIC_API_KEY, summarize: fetchAnthropicSummary },
    { name: 'OpenAI', key: process.env.OPENAI_API_KEY, summarize: fetchOpenAISummary },
  ]
  for (const { name, key, summarize } of providers) {
    if (!key) continue
    try {
      return await summarize(key, prices)
    } catch (err) {
      console.error(`${name} error:`, err)
    }
  }
  throw new Error('No AI provider gave a summary')
}

let running: Promise<SummaryText> | undefined

/** One summary for everybody. The CDN keeps a copy for each query string, so without this any made-up one would pay for a new summary. */
async function sharedSummary(prices: AssetPrice[]): Promise<SummaryText> {
  const generate = () => running ??= generateSummary(prices).finally(() => { running = undefined })
  const summary = await unstable_cache(() => generate(), ['ai-summary'], { revalidate: SUMMARY_SECONDS })()
  // Next gives an expired entry once more while it refreshes it, however old it is.
  return Date.now() - Date.parse(summary.timestamp) > MAX_AGE_SECONDS * 1000 ? generate() : summary
}

export async function GET() {
  const snapshot = await loadPriceSnapshot()
  const prices = snapshot.filter(price => !isSectorQuote(price))
  // Measured here so neither the model nor the rule-based text can invent them.
  const sectors = sectorPerformance(snapshot)
  const hasProvider = process.env.GROQ_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY
  const summary = hasProvider ? await sharedSummary(prices).catch(() => null) : null

  return NextResponse.json({ ...summary ?? getMockAISummary(prices.length ? prices : undefined), sectors }, {
    headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
  })
}

function extractJSON(text: string): unknown | null {
  try { return JSON.parse(text) } catch {}
  const start = text.indexOf('{')
  if (start === -1) return null
  for (let end = text.length - 1; end > start; end--) {
    if (text[end] !== '}') continue
    try { return JSON.parse(text.slice(start, end + 1)) } catch {}
  }
  return null
}

function validateSummary(obj: unknown): obj is SummaryText {
  if (typeof obj !== 'object' || obj === null) return false
  const candidate = obj as Record<string, unknown>
  const validSentiments = ['bullish', 'bearish', 'neutral']
  return (
    typeof candidate.summary === 'string' && candidate.summary.length > 0 &&
    validSentiments.includes(candidate.sentiment as string) &&
    typeof candidate.sentimentScore === 'number' && isFinite(candidate.sentimentScore) &&
    Array.isArray(candidate.keyPoints)
  )
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    sentiment: { type: 'string', enum: ['bullish', 'bearish', 'neutral'] },
    sentimentScore: { type: 'number' },
    summary: { type: 'string' },
    keyPoints: { type: 'array', items: { type: 'string' } },
  },
  required: ['sentiment', 'sentimentScore', 'summary', 'keyPoints'],
  additionalProperties: false,
}

async function fetchGroqSummary(apiKey: string, prices: AssetPrice[]): Promise<SummaryText> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'openai/gpt-oss-20b',
      // This model thinks before it answers, and the thinking may count towards the limit.
      reasoning_effort: 'low',
      max_completion_tokens: 2000,
      temperature: 0.7,
      messages: [{ role: 'user', content: buildPrompt(prices) }],
      response_format: { type: 'json_schema', json_schema: { name: 'summary', strict: true, schema: SUMMARY_SCHEMA } },
    }),
    signal: AbortSignal.timeout(12000),
  })

  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const data = await res.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('Groq: empty response')
  const parsed = extractJSON(content) as Record<string, unknown>
  if (!parsed) throw new Error('Groq: no valid JSON in response')
  if (!validateSummary(parsed)) throw new Error('Groq: response missing required fields')
  return { ...parsed, timestamp: new Date().toISOString(), isDemo: false, source: 'Groq + snapshot notowań' }
}

async function fetchAnthropicSummary(apiKey: string, prices: AssetPrice[]): Promise<SummaryText> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5',
      max_tokens: 600,
      messages: [{ role: 'user', content: buildPrompt(prices) }],
    }),
    signal: AbortSignal.timeout(12000),
  })

  if (!res.ok) throw new Error(`Anthropic ${res.status}`)
  const data = await res.json()
  const text = data.content?.[0]?.text
  if (!text) throw new Error('Anthropic: empty content')
  const parsed = extractJSON(text) as Record<string, unknown>
  if (!parsed) throw new Error('Anthropic: no valid JSON in response')
  if (!validateSummary(parsed)) throw new Error('Anthropic: response missing required fields')
  return { ...parsed, timestamp: new Date().toISOString(), isDemo: false, source: 'Anthropic + snapshot notowań' }
}

async function fetchOpenAISummary(apiKey: string, prices: AssetPrice[]): Promise<SummaryText> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      max_tokens: 600,
      messages: [{ role: 'user', content: buildPrompt(prices) }],
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(12000),
  })

  if (!res.ok) throw new Error(`OpenAI ${res.status}`)
  const data = await res.json()
  const content = data.choices?.[0]?.message?.content
  if (!content) throw new Error('OpenAI: empty choices')
  const parsed = extractJSON(content) as Record<string, unknown>
  if (!parsed) throw new Error('OpenAI: no valid JSON in response')
  if (!validateSummary(parsed)) throw new Error('OpenAI: response missing required fields')
  return { ...parsed, timestamp: new Date().toISOString(), isDemo: false, source: 'OpenAI + snapshot notowań' }
}
