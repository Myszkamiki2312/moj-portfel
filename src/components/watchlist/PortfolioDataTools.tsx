'use client'
import { useRef, useState } from 'react'
import { useStore } from '@/lib/store/useStore'
import { createPortfolioBackup, parsePortfolioBackup } from '@/lib/utils/portfolioBackup'
import { entryPurchases } from '@/lib/utils/portfolio'
import { useCloudSync } from '@/lib/hooks/useCloudSync'
import CloudSync from './CloudSync'

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

const SYMBOLS: Partial<Record<Intl.LDMLPluralRule, string>> = { one: 'symbol', few: 'symbole' }

/** "1 symbol", "2 symbole", "5 symboli". */
function countSymbols(count: number): string {
  return `${count} ${SYMBOLS[new Intl.PluralRules('pl').select(count)] ?? 'symboli'}`
}

async function readJson(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text())
  } catch {
    throw new Error('Nie udało się odczytać pliku. Jest uszkodzony lub nie jest kopią portfela.')
  }
}

function csvCell(value: unknown): string {
  // Polish spreadsheets read "1.5" as text or a date.
  const text = typeof value === 'number' ? String(value).replace('.', ',') : String(value ?? '')
  return `"${text.replaceAll('"', '""')}"`
}

export default function PortfolioDataTools({ currencies }: { currencies: Record<string, string> }) {
  const { watchlist, alerts, baseCurrency, backedUp, markBackedUp, replacePortfolioState } = useStore()
  const cloud = useCloudSync()
  const [cloudOpen, setCloudOpen] = useState(false)
  const needsBackup = !cloud.code && !backedUp && watchlist.some(entry => entryPurchases(entry).length > 0)
  const inputRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<string | null>(null)

  const exportJson = () => {
    const backup = createPortfolioBackup(watchlist, alerts, baseCurrency)
    downloadFile(
      `portfel-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 2),
      'application/json;charset=utf-8'
    )
    markBackedUp()
    setMessage('Zapisano kopię JSON')
  }

  const exportCsv = () => {
    const header = ['symbol', 'nazwa', 'typ', 'waluta_notowania', 'transakcja', 'data', 'ilosc', 'cena', 'kurs_do_PLN', 'prowizja']
    const rows = watchlist.flatMap(entry => {
      const transactions = [
        ...entryPurchases(entry).map(item => ({ ...item, kind: 'kupno' })),
        ...(entry.sales ?? []).map(item => ({ ...item, kind: 'sprzedaż' })),
      ]
      return (transactions.length ? transactions : [undefined]).map(item => [
        entry.symbol,
        entry.name,
        entry.type,
        currencies[entry.symbol] ?? '',
        item?.kind ?? '',
        item?.date ?? '',
        item?.quantity ?? '',
        item?.price ?? '',
        item?.fxToPln ?? '',
        item?.fee ?? '',
      ])
    })
    const csv = [header, ...rows].map(row => row.map(csvCell).join(';')).join('\n')
    downloadFile(
      `portfel-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${csv}`,
      'text/csv;charset=utf-8'
    )
    setMessage('Zapisano CSV')
  }

  const importJson = async (file: File | undefined) => {
    if (!file) return
    try {
      const backup = parsePortfolioBackup(await readJson(file))
      const current = useStore.getState()
      const losesData = current.alerts.length > 0 || current.watchlist.some(entry => entryPurchases(entry).length > 0)
      if (losesData && !window.confirm(`Wczytać kopię (${countSymbols(backup.watchlist.length)})? Zastąpi obecne transakcje, alerty i listę obserwowanych${current.cloud ? ', także w chmurze' : ''}.`)) return
      replacePortfolioState(backup)
      markBackedUp()
      setMessage(`Zaimportowano ${countSymbols(backup.watchlist.length)}`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nie udało się odczytać pliku')
    } finally {
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <>
    {needsBackup && (
      <div className="flex items-center gap-3 border-t border-line px-4 py-3 text-xs">
        <p className="flex-1 text-warn">Portfel jest tylko w tej przeglądarce, a ostatnich zmian nie ma w kopii.</p>
        <div className="flex shrink-0 flex-col gap-2">
          <button type="button" onClick={() => setCloudOpen(true)} className="btn-primary">Włącz chmurę</button>
          <button type="button" onClick={exportJson} className="btn">Zapisz kopię</button>
        </div>
      </div>
    )}
    {cloud.conflict && (
      <div role="alert" className="flex flex-col gap-2 border-t border-line px-4 py-3 text-xs">
        <p className="text-warn">Portfel w chmurze różni się od tego na tym urządzeniu. Który zostawić? Drugi zostanie zastąpiony.</p>
        <div className="flex gap-2">
          <button type="button" disabled={cloud.busy} onClick={() => void cloud.resolve('cloud')} className="btn flex-1">Z chmury</button>
          <button type="button" disabled={cloud.busy} onClick={() => void cloud.resolve('device')} className="btn flex-1">Z tego urządzenia</button>
        </div>
      </div>
    )}
    {cloud.code && !cloud.conflict && (
      <button type="button" onClick={() => setCloudOpen(true)} className="flex w-full items-center gap-2 border-t border-line px-4 py-3 text-left text-xs text-muted hover:text-ink">
        <span aria-hidden="true" className={cloud.message ? 'text-warn' : 'text-up'}>●</span>
        <span className="flex-1">{cloud.message ?? (cloud.busy || cloud.unsaved ? 'Zapisuję w chmurze…' : 'Zapisane w chmurze')}</span>
        <span>Pokaż kod</span>
      </button>
    )}
    {cloudOpen && <CloudSync cloud={cloud} onClose={() => setCloudOpen(false)} />}
    <details className="border-t border-line text-xs">
      <summary className="cursor-pointer px-4 py-3 font-medium text-muted hover:text-ink">Kopia i eksport danych</summary>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
      <button onClick={exportJson} className="btn">
        Zapisz kopię
      </button>
      <button onClick={exportCsv} className="btn">
        Eksport CSV
      </button>
      <button onClick={() => inputRef.current?.click()} className="btn">
        Wczytaj kopię
      </button>
      <button type="button" onClick={() => setCloudOpen(true)} className="btn">
        Chmura
      </button>
      {message && (
        <span className="basis-full truncate text-muted" title={message}>{message}</span>
      )}
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={event => void importJson(event.target.files?.[0])}
      />
      </div>
    </details>
    </>
  )
}
