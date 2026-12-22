'use client'
import { useEffect, useRef, useState } from 'react'
import { useStore } from '@/lib/store/useStore'
import { createPortfolioBackup, parsePortfolioBackup } from '@/lib/utils/portfolioBackup'
import {
  isCloudConfigured,
  loadCloudSession,
  pullCloudPortfolio,
  pushCloudPortfolio,
  saveCloudSession,
  signInToCloud,
  signUpToCloud,
  type CloudSession,
} from '@/lib/cloud/supabase'

export default function CloudSync() {
  const { watchlist, alerts, baseCurrency, replacePortfolioState } = useStore()
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<CloudSession | null>(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const pendingRequest = useRef<AbortController | null>(null)
  const configured = isCloudConfigured()

  useEffect(() => {
    setSession(loadCloudSession())
    return () => {
      pendingRequest.current?.abort()
      pendingRequest.current = null
    }
  }, [])

  const run = async (operation: (signal: AbortSignal) => Promise<void>) => {
    if (pendingRequest.current) return
    const request = new AbortController()
    pendingRequest.current = request
    setBusy(true)
    setMessage(null)
    try {
      await operation(request.signal)
    } catch (error) {
      if (!request.signal.aborted) setMessage(error instanceof Error ? error.message : 'Operacja nie powiodła się')
    } finally {
      if (pendingRequest.current === request) {
        pendingRequest.current = null
        setBusy(false)
      }
    }
  }

  const signIn = () => run(async signal => {
    const next = await signInToCloud(email.trim(), password, signal)
    signal.throwIfAborted()
    setSession(next)
    setPassword('')
    setMessage('Zalogowano')
  })

  const signUp = () => run(async signal => {
    const next = await signUpToCloud(email.trim(), password, signal)
    signal.throwIfAborted()
    setSession(next)
    setPassword('')
    setMessage(next ? 'Konto utworzone i zalogowane' : 'Sprawdź e-mail i potwierdź konto')
  })

  const push = () => session && run(async signal => {
    const active = await pushCloudPortfolio(session, createPortfolioBackup(watchlist, alerts, baseCurrency), signal)
    signal.throwIfAborted()
    setSession(active)
    setMessage('Portfel wysłany do chmury')
  })

  const pull = () => session && run(async signal => {
    if (!window.confirm('Pobrać portfel z chmury i zastąpić lokalne dane?')) return
    const result = await pullCloudPortfolio(session, signal)
    signal.throwIfAborted()
    setSession(result.session)
    if (!result.state) {
      setMessage('W chmurze nie ma jeszcze kopii portfela')
      return
    }
    replacePortfolioState(parsePortfolioBackup(result.state))
    setMessage(`Pobrano kopię${result.updatedAt ? ` z ${new Date(result.updatedAt).toLocaleString('pl-PL')}` : ''}`)
  })

  const signOut = () => {
    pendingRequest.current?.abort()
    pendingRequest.current = null
    setBusy(false)
    saveCloudSession(null)
    setSession(null)
    setMessage('Wylogowano')
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn"
        title={configured ? 'Logowanie i synchronizacja Supabase' : 'Wymaga konfiguracji Supabase'}
      >
        Chmura{session ? ' ●' : ''}
      </button>

      {open && (
        <div className="fixed inset-0 z-[10020] bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Synchronizacja chmurowa">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-page p-5 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-medium">Synchronizacja z chmurą</h2>
              <button onClick={() => setOpen(false)} aria-label="Zamknij" className="rounded-full p-2 leading-none text-muted hover:bg-hover">✕</button>
            </div>

            {!configured ? (
              <div className="leading-relaxed text-muted">
                Funkcja jest gotowa, ale wymaga zmiennych{' '}
                <code className="text-ink">NEXT_PUBLIC_SUPABASE_URL</code>,{' '}
                <code className="text-ink">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{' '}
                oraz tabeli <code className="text-ink">dashboard_states</code>.
              </div>
            ) : !session ? (
              <div className="flex flex-col gap-2">
                <input value={email} onChange={event => setEmail(event.target.value)} type="email" placeholder="E-mail" className="field" />
                <input value={password} onChange={event => setPassword(event.target.value)} type="password" placeholder="Hasło (min. 6 znaków)" className="field" />
                <div className="flex gap-2">
                  <button disabled={busy || !email || password.length < 6} onClick={() => void signIn()} className="btn-primary flex-1">Zaloguj</button>
                  <button disabled={busy || !email || password.length < 6} onClick={() => void signUp()} className="btn flex-1">Załóż konto</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="text-muted">Konto: <span className="text-ink">{session.user.email ?? session.user.id}</span></div>
                <div className="grid grid-cols-2 gap-2">
                  <button disabled={busy} onClick={() => void push()} className="btn-primary">Wyślij ↑</button>
                  <button disabled={busy} onClick={() => void pull()} className="btn">Pobierz ↓</button>
                </div>
                <button onClick={signOut} className="btn">Wyloguj</button>
              </div>
            )}
            {message && <div className="mt-4 border-t border-line pt-3 text-muted">{message}</div>}
          </div>
        </div>
      )}
    </>
  )
}
