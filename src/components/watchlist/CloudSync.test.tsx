import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { loadCloudSession, pullCloudPortfolio } from '@/lib/cloud/supabase'
import { useStore } from '@/lib/store/useStore'
import { createPortfolioBackup } from '@/lib/utils/portfolioBackup'
import CloudSync from './CloudSync'

vi.mock('@/lib/cloud/supabase', () => ({
  isCloudConfigured: () => true,
  loadCloudSession: vi.fn(),
  pullCloudPortfolio: vi.fn(),
  saveCloudSession: vi.fn(),
  pushCloudPortfolio: vi.fn(),
  signInToCloud: vi.fn(),
  signUpToCloud: vi.fn(),
}))

it('ignores a portfolio download that completes after logout', async () => {
  const original = useStore.getState()
  const session = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'old-account' } }
  let reply!: (result: Awaited<ReturnType<typeof pullCloudPortfolio>>) => void
  vi.mocked(loadCloudSession).mockReturnValue(session)
  vi.mocked(pullCloudPortfolio).mockImplementation(() => new Promise(resolve => { reply = resolve }))
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find(item => item.textContent?.startsWith(label))
    expect(button).toBeDefined()
    await act(async () => button!.click())
  }

  try {
    await act(async () => root.render(<CloudSync />))
    await click('Chmura')
    await click('Pobierz')
    const signal = vi.mocked(pullCloudPortfolio).mock.calls[0][1]
    await click('Wyloguj')
    expect(signal?.aborted).toBe(true)

    await act(async () => reply({ session, state: createPortfolioBackup([], [], 'EUR') }))

    expect(container.textContent).toContain('Wylogowano')
    expect(container.textContent).not.toContain('old-account')
    expect(useStore.getState().watchlist).toEqual(original.watchlist)
    expect(useStore.getState().baseCurrency).toBe(original.baseCurrency)
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
