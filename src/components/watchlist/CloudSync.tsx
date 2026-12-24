'use client'
import { useState } from 'react'
import { cleanCode } from '@/lib/cloud/vault'
import type { CloudSyncState } from '@/lib/hooks/useCloudSync'

/** Turns the cloud on, connects a device to it and shows the code. */
export default function CloudSync({ cloud, onClose }: { cloud: CloudSyncState; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [copied, setCopied] = useState(false)
  const code = cleanCode(typed)

  return (
    <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Chmura" onKeyDown={event => { if (event.key === 'Escape') onClose() }}>
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-line bg-page p-5 text-sm shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-medium">Chmura</h2>
          <button type="button" autoFocus onClick={onClose} aria-label="Zamknij" className="rounded-full p-2 leading-none text-muted hover:bg-hover">✕</button>
        </div>

        {cloud.code ? <>
          <p className="text-muted">Portfel zapisuje się sam po każdej zmianie. Aby zobaczyć go na innym urządzeniu, wpisz tam ten kod:</p>
          <output aria-label="Kod chmury" className="num select-all break-words rounded-xl bg-hover p-3 text-center text-base font-medium">{cloud.code}</output>
          <button type="button" onClick={() => void navigator.clipboard.writeText(cloud.code!).then(() => setCopied(true), () => undefined)} className="btn">{copied ? 'Skopiowano' : 'Kopiuj kod'}</button>
          <p className="text-xs text-warn">Zapisz kod w bezpiecznym miejscu i nikomu go nie podawaj. Daje pełny dostęp do portfela, a bez niego nikt nie odczyta kopii z chmury.</p>
          <div className="flex gap-2 text-xs">
            <button type="button" disabled={cloud.busy} onClick={cloud.disconnect} className="btn flex-1">Odłącz to urządzenie</button>
            <button type="button" disabled={cloud.busy} onClick={() => { if (window.confirm('Usunąć portfel z chmury? Tego nie da się cofnąć. Portfel na urządzeniach zostanie.')) void cloud.erase() }} className="btn flex-1 hover:text-down">Usuń z chmury</button>
          </div>
        </> : <>
          <p className="text-muted">Ten sam portfel na telefonie i komputerze. Dane są szyfrowane na Twoim urządzeniu, więc serwer nie może ich odczytać.</p>
          <button type="button" disabled={cloud.busy} onClick={() => void cloud.start()} className="btn-primary">Włącz chmurę</button>
          <form onSubmit={event => { event.preventDefault(); if (code) void cloud.connect(code) }} className="flex flex-col gap-2 border-t border-line pt-4">
            <label className="flex flex-col gap-1 text-xs text-muted">
              Mam już kod z innego urządzenia
              <input value={typed} onChange={event => setTyped(event.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" className="field num" />
            </label>
            <button type="submit" disabled={cloud.busy || !code} className="btn">Połącz</button>
            <p className="text-xs text-muted">Lista obserwowanych z tego urządzenia zostanie zastąpiona tą z chmury.</p>
          </form>
        </>}
        {(cloud.busy || cloud.message) && <p role="status" className="border-t border-line pt-3 text-xs">{cloud.busy ? 'Łączę z chmurą…' : cloud.message}</p>}
      </div>
    </div>
  )
}
