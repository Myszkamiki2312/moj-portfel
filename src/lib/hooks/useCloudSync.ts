import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteCloud, readCloud, writeCloud, type CloudCopy } from '@/lib/cloud/client'
import { cloudKeys, createCode } from '@/lib/cloud/vault'
import { useStore } from '@/lib/store/useStore'
import { entryPurchases } from '@/lib/utils/portfolio'
import { createPortfolioBackup, parsePortfolioBackup, type PortfolioBackupV1 } from '@/lib/utils/portfolioBackup'

const SAVE_DELAY_MS = 3000
// Reading on every tab switch would use up the free limit of the storage.
const CHECK_INTERVAL_MS = 60_000
const MAXIMUM_RETRIES = 3

/** What is synchronized, in one fixed form that can be compared. */
function contentOf(backup: Omit<PortfolioBackupV1, 'version' | 'exportedAt'>): string {
  const { watchlist, alerts, baseCurrency } = parsePortfolioBackup(backup)
  return JSON.stringify({ watchlist, alerts, baseCurrency })
}

/** Keeps the portfolio the same on every device connected with one code. Use it once per page. */
export function useCloudSync() {
  const code = useStore(state => state.cloud?.code)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  /** The cloud copy, when both it and this device changed since they were last the same. */
  const [conflict, setConflict] = useState<CloudCopy | null>(null)
  const running = useRef(false)
  const again = useRef(false)
  const retries = useRef(0)
  const checkedAt = useRef(0)

  const apply = (copy: CloudCopy, linked: string) => {
    useStore.getState().replacePortfolioState(parsePortfolioBackup(JSON.parse(copy.text)))
    useStore.setState({ cloud: { code: linked, synced: copy.text } })
  }

  const sync = useCallback(async () => {
    const link = useStore.getState().cloud
    if (!link) return
    if (running.current) { again.current = true; return }
    running.current = true
    setBusy(true)
    try {
      const keys = await cloudKeys(link.code)
      const remote = await readCloud(keys)
      checkedAt.current = Date.now()
      const current = useStore.getState()
      if (current.cloud?.code !== link.code) return
      const local = contentOf(current)
      if (!remote && link.synced !== undefined) {
        useStore.setState({ cloud: null })
        setMessage('Kopia w chmurze została usunięta. Portfel na tym urządzeniu został.')
      } else if (remote && remote.text !== link.synced && remote.text !== local) {
        if (local !== link.synced) return setConflict(remote)
        apply(remote, link.code)
      } else {
        // Another device saved in the meantime: read its copy first.
        if (remote?.text !== local && !await writeCloud(keys, local, remote?.version)) {
          if (++retries.current > MAXIMUM_RETRIES) throw new Error('Nie udało się zapisać w chmurze. Spróbuję po następnej zmianie.')
          again.current = true
          return
        }
        if (useStore.getState().cloud?.code === link.code) useStore.setState({ cloud: { code: link.code, synced: local } })
      }
      setConflict(null)
      setMessage(previous => useStore.getState().cloud ? null : previous)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nie udało się zsynchronizować portfela.')
    } finally {
      running.current = false
      if (!again.current) retries.current = 0
      setBusy(false)
      if (again.current) { again.current = false; setTimeout(() => void sync(), 500) }
    }
  }, [])

  useEffect(() => {
    if (!code) return
    void sync()
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = useStore.subscribe((state, previous) => {
      if (state.watchlist === previous.watchlist && state.alerts === previous.alerts && state.baseCurrency === previous.baseCurrency) return
      clearTimeout(timer)
      timer = setTimeout(() => void sync(), SAVE_DELAY_MS)
    })
    const check = () => {
      if (document.visibilityState === 'visible' && Date.now() - checkedAt.current > CHECK_INTERVAL_MS) void sync()
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      clearTimeout(timer)
      stop()
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [code, sync])

  /** Runs a step the user asked for and shows why it failed. */
  const run = async (step: () => Promise<void>) => {
    setBusy(true)
    setMessage(null)
    try {
      await step()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Operacja nie powiodła się.')
    } finally {
      setBusy(false)
    }
  }

  const start = () => run(async () => {
    const fresh = createCode()
    const text = contentOf(useStore.getState())
    const saved = await writeCloud(await cloudKeys(fresh), text, undefined).catch(error => {
      throw error instanceof Error && error.message.startsWith('Kod') ? new Error('Ta chmura jest już włączona. Połącz to urządzenie swoim kodem.') : error
    })
    if (!saved) throw new Error('Ta chmura jest już włączona. Połącz to urządzenie swoim kodem.')
    useStore.setState({ cloud: { code: fresh, synced: text } })
  })

  const connect = (existing: string) => run(async () => {
    const remote = await readCloud(await cloudKeys(existing))
    if (!remote) throw new Error('W chmurze nie ma jeszcze portfela. Najpierw włącz ją na pierwszym urządzeniu.')
    const state = useStore.getState()
    const hasOwnData = state.alerts.length > 0 || state.watchlist.some(entry => entryPurchases(entry).length > 0)
    if (!hasOwnData || contentOf(state) === remote.text) return apply(remote, existing)
    useStore.setState({ cloud: { code: existing } })
    setConflict(remote)
  })

  const resolve = (keep: 'cloud' | 'device') => run(async () => {
    const link = useStore.getState().cloud
    if (!conflict || !link) return
    if (keep === 'cloud') apply(conflict, link.code)
    // From now on this device counts as the newer one, unless the cloud changes again.
    else useStore.setState({ cloud: { ...link, synced: conflict.text } })
    setConflict(null)
    await sync()
  })

  const disconnect = () => {
    useStore.setState({ cloud: null })
    setConflict(null)
    setMessage('To urządzenie jest odłączone. Portfel na nim został.')
  }

  const erase = () => run(async () => {
    const link = useStore.getState().cloud
    if (!link) return
    await deleteCloud(await cloudKeys(link.code))
    useStore.setState({ cloud: null })
    setConflict(null)
    setMessage('Usunięto kopię z chmury. Portfel na tym urządzeniu został.')
  })

  return { code, busy, message, conflict: conflict !== null, start, connect, resolve, disconnect, erase }
}

export type CloudSyncState = ReturnType<typeof useCloudSync>
