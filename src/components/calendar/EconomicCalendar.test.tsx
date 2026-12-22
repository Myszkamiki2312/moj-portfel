import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import useSWR from 'swr'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EconomicEvent } from '@/types'
import EconomicCalendar from './EconomicCalendar'

vi.mock('swr', () => ({ default: vi.fn() }))

const event: EconomicEvent = {
  id: 'release-1',
  date: '2026-12-03',
  time: '14:30',
  country: 'US',
  flag: '🇺🇸',
  event: 'Odczyt inflacji',
  importance: 'high',
}

beforeEach(() => vi.stubGlobal('React', React))
afterEach(() => vi.unstubAllGlobals())

function renderCalendar(data: EconomicEvent[] | undefined, error?: Error): HTMLDivElement {
  vi.mocked(useSWR).mockReturnValue({ data, error, isLoading: false, isValidating: false, mutate: vi.fn() })
  const container = document.createElement('div')
  container.innerHTML = renderToStaticMarkup(<EconomicCalendar />)
  return container
}

describe('EconomicCalendar', () => {
  it.each([
    ['delayed', 'Opóźnione'],
    ['demo', 'Dane demo'],
    ['live', 'Bieżące'],
  ] as const)('shows the %s status and polls every 15 minutes', (quality, badge) => {
    const { innerHTML } = renderCalendar([{ ...event, quality }])

    expect(innerHTML).toContain(`>${badge}</span>`)
    expect(useSWR).toHaveBeenLastCalledWith('/api/calendar', expect.any(Function), expect.objectContaining({
      refreshInterval: 15 * 60_000,
    }))
  })

  it('keeps cached events visible when a refresh fails', () => {
    const panel = renderCalendar([{ ...event, quality: 'delayed' }], new Error('HTTP 503'))
    expect(panel.textContent).toContain('Odczyt inflacji')
    expect(panel.textContent).toContain('Błąd odświeżania kalendarza')
  })

  it('shows a load error when there are no cached events', () => {
    const panel = renderCalendar(undefined, new Error('HTTP 503'))
    expect(panel.textContent).toContain('Błąd ładowania kalendarza')
    expect(panel.textContent).not.toContain('Ładowanie')
  })

  it.each([
    ['0,2%', '0%', 'text-up'],
    ['−0,2%', '0%', 'text-down'],
    ['0,0%', '0%', 'text-ink'],
    ['$1\u00a0234,2M', '$1\u00a0234,1M', 'text-up'],
    ['0.2%', '0.5%', 'text-down'],
    ['0,2%', '—', 'text-ink'],
  ])('colors the actual value %s compared with forecast %s', (actual, forecast, color) => {
    const panel = renderCalendar([{ ...event, actual, forecast }])
    const reading = [...panel.querySelectorAll('span')].find(span => span.textContent === actual)
    expect(reading?.classList.contains(color)).toBe(true)
  })
})
