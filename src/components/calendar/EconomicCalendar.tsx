'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { EconomicEvent } from '@/types'
import Card from '@/components/ui/Card'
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
  high: { label: 'Wysoka', dots: 3 },
  medium: { label: 'Średnia', dots: 2 },
  low: { label: 'Niska', dots: 1 },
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
  if (!Number.isFinite(actual) || !Number.isFinite(forecast) || actual === forecast) return 'text-ink'
  return actual > forecast ? 'text-up' : 'text-down'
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
  const calendarBadge = loadFailed ? 'Błąd' : hasDemoData ? 'Dane demo' : hasDelayedData ? 'Opóźnione' : hasEvents ? 'Bieżące' : 'Ładowanie'

  return (
    <Card title="Kalendarz ekonomiczny" badge={calendarBadge} badgeColor={loadFailed ? 'red' : hasDemoData ? 'amber' : 'muted'}>
      <div className="flex flex-wrap items-center gap-1 px-4 pb-3">
        <select
          value={countryFilter}
          onChange={event => setCountryFilter(event.target.value)}
          className="mr-1 rounded-full border border-line bg-page px-3 py-1 text-xs"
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
            aria-pressed={importanceFilter === importance}
            title={importance === 'all' ? undefined : 'Ważność wydarzenia'}
            className={clsx('chip', importanceFilter === importance && 'chip-on')}
          >
            {importance === 'all' ? 'Wszystkie' : IMPORTANCE_CONFIG[importance].label}
          </button>
        ))}
      </div>
      {error && (
        <p role="status" className={clsx('px-4 pb-3 text-xs', hasEvents ? 'text-warn' : 'text-down')}>
          {hasEvents && !hasDemoData
            ? '⚠ Błąd odświeżania kalendarza · ostatnio pobrane wydarzenia'
            : '⚠ Błąd ładowania kalendarza'}
        </p>
      )}
      {loadFailed ? null : isLoading && !hasEvents ? (
        <SkeletonBlock rows={6} />
      ) : visibleEvents.length === 0 ? (
        <p className="px-4 pb-4 text-muted">Brak wydarzeń dla wybranych filtrów.</p>
      ) : (
        <div className="max-h-[420px] overflow-y-auto border-t border-line" tabIndex={0} role="group" aria-label="Wydarzenia">
          {sortedDays.map(([date, dayEvents]) => (
            <div key={date}>
              <h3 className="sticky top-0 bg-hover px-4 py-1.5 text-xs font-medium">{formatDate(date)}</h3>
              <ul className="divide-y divide-line">
                {dayEvents.map(event => {
                  const importance = IMPORTANCE_CONFIG[event.importance] ?? IMPORTANCE_CONFIG.low
                  return (
                    <li key={event.id} title={event.source} className="flex gap-3 px-4 py-2.5">
                      <span className="num w-10 shrink-0 text-xs leading-5 text-muted">{event.time}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span>{event.flag} {event.event}</span>
                          <span role="img" aria-label={`Ważność: ${importance.label.toLowerCase()}`} className="flex shrink-0 gap-0.5 pt-1.5">
                            {[1, 2, 3].map(dot => <span key={dot} className={clsx('h-1.5 w-1.5 rounded-full', dot <= importance.dots ? 'bg-ink' : 'bg-line')} />)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                          {event.actual != null && <span>Odczyt: <span className={clsx('font-medium', readingColor(event))}>{event.actual}</span></span>}
                          {event.forecast && <span>Prognoza: <span className="text-ink">{event.forecast}</span></span>}
                          {event.previous && <span>Poprzednio: <span className="text-ink">{event.previous}</span></span>}
                          {event.sourceUrl && <a href={event.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent">Źródło ↗</a>}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className={clsx('border-t border-line px-4 py-2 text-xs', hasDemoData ? 'text-warn' : 'text-muted')}>
        {hasDemoData
          ? 'Dane demonstracyjne · to nie jest aktualny kalendarz'
          : `TradingView, źródło nieoficjalne · czas polski · odświeżanie co ${REFRESH_MINUTES} min`}
      </p>
    </Card>
  )
}
