import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { readCloud, writeCloud } from '@/lib/cloud/client'
import { createCode } from '@/lib/cloud/vault'
import { useStore } from '@/lib/store/useStore'
import { useCloudSync, type CloudSyncState } from './useCloudSync'

vi.mock('@/lib/cloud/client', () => ({ readCloud: vi.fn(), writeCloud: vi.fn(), deleteCloud: vi.fn() }))
vi.mock('@/lib/cloud/vault', () => ({ cloudKeys: vi.fn(async () => ({ id: 'id' })), createCode: vi.fn() }))

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(readCloud).mockReset()
  vi.mocked(writeCloud).mockReset()
  Reflect.deleteProperty(document, 'visibilityState')
  useStore.setState({ cloud: null })
})

async function observe(verify: (cloud: () => CloudSyncState) => Promise<void>) {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let latest: CloudSyncState
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(function Probe() { latest = useCloudSync(); return null })))
  try {
    await verify(() => latest)
  } finally {
    await act(async () => root.unmount())
  }
}

function show(visibilityState: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: visibilityState })
  document.dispatchEvent(new Event('visibilitychange'))
}

/** A cloud that saves, with the answer to the first save lost on request. */
function fakeCloud({ loseFirstAnswer = false } = {}) {
  let text: string | null = null
  let saves = 0
  vi.mocked(readCloud).mockImplementation(async () => text === null ? null : { text, version: String(saves) })
  vi.mocked(writeCloud).mockImplementation(async (_keys, next) => {
    text = next
    if (++saves === 1 && loseFirstAnswer) throw new Error('Brak połączenia z chmurą.')
    return true
  })
}

it('stops retrying a save that the cloud keeps refusing', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.mocked(readCloud).mockResolvedValue({ text: 'old', version: '"1"' })
  vi.mocked(writeCloud).mockResolvedValue(false)
  useStore.setState({ cloud: { code: 'code', synced: 'old' } })
  let message: string | null = null
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(function Probe() { message = useCloudSync().message; return null })))
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })

  expect(writeCloud).toHaveBeenCalledTimes(4)
  expect(message).toContain('Nie udało się zapisać')
  await act(async () => root.unmount())
  useStore.setState({ cloud: null })
})

it('keeps the code when the answer to the first save is lost, and recovers when the connection returns', async () => {
  vi.mocked(createCode).mockReturnValue('fresh')
  fakeCloud({ loseFirstAnswer: true })
  await observe(async cloud => {
    await act(async () => cloud().start())
    expect(useStore.getState().cloud).toEqual({ code: 'fresh' })
    expect(cloud().message).toBe('Brak połączenia z chmurą.')

    await act(async () => { window.dispatchEvent(new Event('online')) })
    expect(useStore.getState().cloud).toMatchObject({ code: 'fresh', synced: expect.any(String) })
    expect(cloud().message).toBeNull()
    expect(writeCloud).toHaveBeenCalledTimes(1)
  })
})

it('stores no code when the cloud cannot be read or belongs to another code', async () => {
  vi.mocked(createCode).mockReturnValue('fresh')
  await observe(async cloud => {
    vi.mocked(readCloud).mockRejectedValueOnce(new Error('Brak połączenia z chmurą.'))
    await act(async () => cloud().start())
    expect(cloud().message).toBe('Brak połączenia z chmurą.')

    vi.mocked(readCloud).mockRejectedValueOnce(new Error('Kod nie pasuje do tej chmury.'))
    await act(async () => cloud().start())
    expect(cloud().message).toBe('Ta chmura jest już włączona. Połącz to urządzenie swoim kodem.')
    expect(useStore.getState().cloud).toBeNull()
    expect(writeCloud).not.toHaveBeenCalled()
  })
})

it('reports a change as unsaved until the cloud has it, and saves at once when the page is hidden', async () => {
  fakeCloud()
  useStore.setState({ cloud: { code: 'code' } })
  await observe(async cloud => {
    expect(writeCloud).toHaveBeenCalledTimes(1)
    expect(cloud()).toMatchObject({ busy: false, unsaved: false })

    await act(async () => useStore.getState().updateWatchlistEntry({ symbol: 'BTC', type: 'crypto' }, { quantity: 1, avgPrice: 5 }))
    expect(cloud().unsaved).toBe(true)
    expect(writeCloud).toHaveBeenCalledTimes(1)

    await act(async () => show('hidden'))
    expect(writeCloud).toHaveBeenCalledTimes(2)
    expect(cloud()).toMatchObject({ busy: false, unsaved: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(writeCloud).toHaveBeenCalledTimes(2)
  })
})
