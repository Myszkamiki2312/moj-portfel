import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { readCloud, writeCloud } from '@/lib/cloud/client'
import { useStore } from '@/lib/store/useStore'
import { useCloudSync } from './useCloudSync'

vi.mock('@/lib/cloud/client', () => ({ readCloud: vi.fn(), writeCloud: vi.fn(), deleteCloud: vi.fn() }))
vi.mock('@/lib/cloud/vault', () => ({ cloudKeys: vi.fn(async () => ({ id: 'id' })), createCode: vi.fn() }))

afterEach(() => vi.useRealTimers())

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
