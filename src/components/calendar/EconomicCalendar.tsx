'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { EconomicEvent } from '@/types'
import TerminalCard from '@/components/ui/TerminalCard'
import { formatDate } from '@/lib/utils/formatters'
import { SkeletonBlock } from '@/components/ui/Skeleton'

const REFRESH_MINUTES = 15

class CalendarFetchError extends Error {
  constructor(status: number, readonly demoEvents: EconomicEvent[]) {
    super(`HTTP ${status}`)
  }
}

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) {
    const body: unknown = response.status === 503 ? await response.json().catch(() => undefined) : undefined
    const demoEvents = Array.isArray(body) && body.every(event => event?.quality === 'demo') ? body : []
    throw new CalendarFetchError(response.status, demoEvents)
  }
  return response.json()
}

const IMPORTANCE_CONFIG = {
  high: { label: '●●●', color: 'text-[#ff0040]' },
  medium: { label: '●●○', color: 'text-[#ffaa00]' },
  low: { label: '●○○', color: 'text-terminal-dim' },
}

const COUNTRY_LABELS: Record<string, string> = {
  US: 'USA', EU: 'Strefa euro', PL: 'Polska', GB: 'Wielka Brytania',
  DE: 'Niemcy', JP: 'Japonia', CN: 'Chiny',
}

function parseCalendarValue(value?: string): number {
  // Calendar values use a decimal comma, optional grouping spaces and units.
  return Number.parseFloat((value ?? '').trim()
    .replace(/^[€$£¥]/, '')
    .replace(/(\d)\s+(?=\d)/g, '$1')
    .replace('−', '-')
    .replace(',', '.'))
}

function readingColor(event: EconomicEvent): string {
  const actual = parseCalendarValue(event.actual)
  const forecast = parseCalendarValue(event.forecast)
  if (!Number.isFinite(actual) || !Number.isFinite(forecast) || actual === forecast) return 'text-[#c8c8c8]'
  return actual > forecast ? 'text-[#00ff41]' : 'text-[#ff0040]'
}

export default function EconomicCalendar() {
  const [countryFilter, setCountryFilter] = useState('ALL')
  const [importanceFilter, setImportanceFilter] = useState<'all' | EconomicEvent['importance']>('all')
  const { data, isLoading, error } = useSWR<EconomicEvent[]>('/api/calendar', fetcher, {
    refreshInterval: REFRESH_MINUTES * 60_000,
    revalidateOnFocus: false,
  })
  const events = data ?? (error instanceof CalendarFetchError ? error.demoEvents : [])

  const countries = [...new Set(events.map(event => event.country))].sort()
  const visibleEvents = events.filter(event =>
    (countryFilter === 'ALL' || event.country === countryFilter)
    && (importanceFilter === 'all' || event.importance === importanceFilter)
  )
  const grouped = visibleEvents.reduce<Record<string, EconomicEvent[]>>((acc, ev) => {
    if (!acc[ev.date]) acc[ev.date] = []
    acc[ev.date].push(ev)
    return acc
  }, {})
  // Sort days chronologically (ISO date strings sort correctly as strings)
  const sortedDays = Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b))
  sortedDays.forEach(([, day]) => day.sort((a, b) => a.time.localeCompare(b.time)))
  const hasDemoData = events.some(event => event.quality === 'demo')
  const hasDelayedData = events.some(event => event.quality === 'delayed')
  const hasEvents = events.length > 0
  const loadFailed = Boolean(error && !hasEvents)
  const calendarBadge = loadFailed ? 'BŁĄD' : hasDemoData ? 'DEMO' : hasDelayedData ? 'OPÓŹNIONE' : hasEvents ? 'BIEŻĄCE' : 'ŁADOWANIE'

  return (
    <TerminalCard
      title="Kalendarz ekonomiczny"
      badge={calendarBadge}
      badgeColor={loadFailed ? 'red' : hasDemoData || !hasEvents ? 'muted' : hasDelayedData ? 'amber' : 'cyan'}
      className="h-full"
    >
      <div className={clsx(
        'px-3 py-1 border-b border-[#1c1c1c] text-[9px]',
        hasDemoData ? 'text-[#ffaa00]' : 'text-terminal-dim'
      )}>
        {hasDemoData
          ? 'Fallback demonstracyjny · harmonogram nie jest aktualnym kalendarzem'
          : `TradingView Economic Calendar — nieoficjalne · czas Europe/Warsaw · aktualizacja co ${REFRESH_MINUTES} min`}
      </div>
      <div className="flex items-center gap-1 px-2 py-1 border-b border-[#1c1c1c] bg-[#050505] text-[9px]">
        <select
          value={countryFilter}
          onChange={event => setCountryFilter(event.target.value)}
          className="bg-black border border-[#2a2a2a] text-terminal-muted px-1 py-0.5 outline-none focus:border-[#ffaa00] max-w-32"
          aria-label="Filtr kraju"
        >
          <option value="ALL">Wszystkie kraje</option>
          {countries.map(country => (
            <option key={country} value={country}>{COUNTRY_LABELS[country] ?? country}</option>
          ))}
        </select>
        {(['all', 'high', 'medium', 'low'] as const).map(importance => (
          <button
            key={importance}
            type="button"
            onClick={() => setImportanceFilter(importance)}
            className={clsx(
              'border px-1.5 py-0.5 transition-colors',
              importanceFilter === importance
                ? 'border-[#ffaa00] text-[#ffaa00]'
                : 'border-[#222] text-terminal-dim hover:text-terminal-text'
            )}
            aria-pressed={importanceFilter === importance}
          >
            {importance === 'all' ? 'WSZ.' : IMPORTANCE_CONFIG[importance].label}
          </button>
        ))}
        <span className="text-terminal-dim ml-auto">{visibleEvents.length}/{events.length}</span>
      </div>
      {error && (
        <div role="status" className={clsx(
          'px-3 py-2 text-[10px]',
          hasEvents ? 'text-[#ffaa00]' : 'text-center text-[#ff0040]'
        )}>
          {hasEvents && !hasDemoData
            ? '⚠ Błąd odświeżania kalendarza · ostatnio pobrane wydarzenia'
            : '⚠ Błąd ładowania kalendarza'}
        </div>
      )}
      {loadFailed ? null : isLoading && !hasEvents ? (
        <SkeletonBlock rows={6} cols={3} />
      ) : visibleEvents.length === 0 ? (
        <div className="p-3 text-terminal-dim text-[11px]">Brak wydarzeń dla wybranych filtrów.</div>
      ) : (
      <div className="flex flex-col divide-y divide-[#1c1c1c]">
        {sortedDays.map(([date, dayEvents]) => (
          <div key={date}>
            <div className="px-3 py-1 bg-black text-[10px] text-[#ffaa00] font-bold uppercase tracking-widest sticky top-0">
              {formatDate(date)}
            </div>
            {dayEvents.map(event => {
              const imp = IMPORTANCE_CONFIG[event.importance] ?? IMPORTANCE_CONFIG.low
              const hasActual = event.actual != null
              return (
                <div
                  key={event.id}
                  className="px-3 py-1.5 hover:bg-[#111] transition-colors"
                  title={event.source}
                >
                  <div className="flex items-start gap-2">
                    <span className={clsx('text-[10px] font-mono shrink-0 mt-0.5', imp.color)}>
                      {imp.label}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-[11px]">{event.flag}</span>
                        <span className="text-terminal-dim text-[10px]">{event.time}</span>
                        <span className="text-[#c8c8c8] text-[11px] truncate">{event.event}</span>
                      </div>
                      <div className="flex gap-3 text-[10px]">
                        {event.forecast && (
                          <span className="text-terminal-dim">
                            Prognoza: <span className="text-[#c8c8c8]">{event.forecast}</span>
                          </span>
                        )}
                        {event.previous && (
                          <span className="text-terminal-dim">
                            Poprz.: <span className="text-[#c8c8c8]">{event.previous}</span>
                          </span>
                        )}
                        {hasActual && (
                          <span className="text-terminal-dim">
                            Odczyt:{' '}
                            <span className={clsx('font-bold', readingColor(event))}>
                              {event.actual}
                            </span>
                          </span>
                        )}
                      </div>
                      {event.sourceUrl && (
                        <a
                          href={event.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[9px] text-terminal-dim hover:text-[#00cccc] transition-colors"
                        >
                          źródło ↗
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      )}
    </TerminalCard>
  )
}
